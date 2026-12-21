"""H02-T. Restore a sanitized test database and apply later archive removal before release."""
import csv
import hashlib
import importlib.util
import io
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import uuid
import wave
from datetime import datetime, timezone
from pathlib import Path

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("lab", here / "local-list-setup.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
root = lab.root
source = json.loads((here / ("exit-local-http-enriched.json" if "--enriched" in sys.argv else "exit-local-http-result.json")).read_text())["db"]
assert re.fullmatch(r"h02t_exit_[0-9a-f]{10}", source)
lab.require_local(source)
report = {"utc": datetime.now(timezone.utc).isoformat(), "source": source, "checks": {}}


def check(name, value, expected):
    report["checks"][name] = {"actual": value, "expected": expected, "passed": value == expected}
    (here / "exit-local-recovery-result.json").write_text(json.dumps(report, indent=2) + "\n")
    if value != expected:
        raise ValueError(name)


def create_database(template=None):
    db = "h02t_restore_" + uuid.uuid4().hex[:10]
    lab.query(source, "create database " + db + " template " + (template or "template0"))
    lab.require_local(db)
    return db


def pg(program, db, *args):
    return subprocess.check_output([str(lab.bin_dir / program), *lab.conn, "-d", db, *args],
                                   env=lab.env, timeout=120)


def schema_digest(db):
    data = pg("pg_dump", db, "--schema-only").splitlines()
    volatile = (b"\\restrict ", b"\\unrestrict ")
    canonical = b"\n".join(line for line in data if not line.startswith(volatile))
    # pg_dump re-parses these two existing views on restore and flattens AND inside the same clause.
    pairs = [
        (b"((i.customer_id = c.customer_id) AND (i.box_id = c.box_id)) AND (c.sn = ANY (i.serials))",
         b"(i.customer_id = c.customer_id) AND (i.box_id = c.box_id) AND (c.sn = ANY (i.serials))"),
        (b"((s.customer_id = p.customer_id) AND (s.channel = p.channel)) AND s.enabled",
         b"(s.customer_id = p.customer_id) AND (s.channel = p.channel) AND s.enabled"),
    ]
    for parenthesized, flat in pairs:
        canonical = canonical.replace(parenthesized,flat)
    return hashlib.sha256(canonical).hexdigest()


def inventory(db):
    rels = lab.query(db, """select n.nspname||'.'||c.relname,c.relkind,
      c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','hi','auth') and c.relkind in ('r','p','v','m','S') order by 1""")
    result = {}
    tables = []
    for row in rels.splitlines():
        name, kind, rls, force = row.split("|")
        assert re.fullmatch(r"\w+\.\w+", name)
        qualifier = ".".join('"' + part + '"' for part in name.split("."))
        result[name] = {"kind": kind, "rls": rls, "forceRls": force}
        if kind == "S":
            tables.append(f"select '{name}',1,encode(extensions.digest(last_value::text||'|'||is_called::text,'sha256'),'hex') from {qualifier}")
        elif kind in ("r", "p", "v", "m"):
            # Each parent and leaf is inventoried independently. No row content leaves the server.
            tables.append(f"""select '{name}',count(*),encode(extensions.digest(
            coalesce(string_agg(row_hash,'' order by row_hash),''),'sha256'),'hex') from
            (select encode(extensions.digest(to_jsonb(t)::text,'sha256'),'hex') row_hash from {qualifier} t) h""")
    for row in lab.query(db, ";\n".join(tables)).splitlines():
        name, count, digest = row.split("|")
        result[name].update(rows=int(count), sha256=digest)
    return result


def exercise_roles(db):
    for role in ("anon", "authenticated", "service_role"):
        sql = f"""select count(*),count(*) filter(where has_table_privilege('{role}',oid,
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) from pg_class
        where relnamespace='hi'::regnamespace and relkind in ('r','p')"""
        check(db+" "+role+" private table effective privileges", lab.query(db,sql), "60|0")
        test = lab.sql(db, f"begin;set local role {role};select count(*) from hi.subject;rollback;")
        check(db+" "+role+" direct read refused", test.returncode != 0 and "permission denied" in test.stderr, True)
        test = lab.sql(db, f"begin;set local role {role};update hi.permission set state='deny' where false;rollback;")
        check(db+" "+role+" direct write refused", test.returncode != 0 and "permission denied" in test.stderr, True)
    check(db+" service card context", lab.query(db, "set role service_role; select brand from public.hommio_card_context('SHARED-LOCAL')"), "Local Kitchen")


def audio_fixture():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        wav.writeframes(b"\x00\x00\x10\x00" * 400)
    return buf.getvalue()


def write_matrix(rows):
    with (here/"exit-object-matrix.csv").open(encoding="utf-8-sig") as original, (here/"exit-local-object-evidence.csv").open("w") as out:
        reader, writer = csv.DictReader(original), csv.writer(out)
        writer.writerow(["对象","本次恢复证据","行数（本地合成库）","恢复前后行摘要","本机RLS/强制RLS","原业务元数据范围"])
        for item in reader:
            name=item["对象"]
            value=rows.get(name)
            if value:
                writer.writerow([name,"已比较结构及行",value["rows"],value["sha256"],value["rls"]+"/"+value["forceRls"],
                                 "私有候选" if name.startswith("hi.") else "本地重建范围，详见原矩阵"])
            else:
                writer.writerow([name,"本次无同名物理关系，见原矩阵的对象类别","","","","未据此认定通过或缺失"])


def main():
    os.umask(0o077)
    db, restored = create_database(source), create_database()
    report.update(backupDatabase=db, restoredDatabase=restored)
    text_value = "Fixture question: vanilla?"
    key = secrets.token_hex(32)
    obj = "fixtures/only/question.wav"
    wave_bytes = audio_fixture()
    audio_sha = hashlib.sha256(wave_bytes).hexdigest()
    permission, use = (str(uuid.uuid4()) for _ in range(2))
    base = "from hi.receipt r where source_key='fixture/question/1'"
    check("preexisting synthetic source receipt exists",lab.query(db,"select count(*) "+base),"1")
    lab.query(db, f"""begin;
      insert into hi.permission(customer_id,channel,scope_id,id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
      select customer_id,channel,scope_id,'{permission}',primary_subject,'archive','local-v1',gen_random_uuid(),1,received_at,received_at,expires_at,'allow' {base};
      insert into hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
      select customer_id,channel,scope_id,'{use}',id,primary_subject,'archive','{permission}',1,received_at {base};
      insert into hi.utterance_source(customer_id,channel,scope_id,receipt_id,archive_use_id,slot,kind,state,captured_at,expires_at,policy_version,key_version,byte_count,digest,verified_at,text_ciphertext)
      select customer_id,channel,scope_id,id,'{use}','question','text','ready',received_at,expires_at,'local-v1','test',octet_length('{text_value}'),extensions.digest('{text_value}','sha256'),received_at,extensions.pgp_sym_encrypt('{text_value}','{key}') {base};
      insert into hi.utterance_source(customer_id,channel,scope_id,receipt_id,archive_use_id,slot,kind,state,captured_at,expires_at,policy_version,key_version,byte_count,digest,verified_at,object_key,object_version,mime_type,duration_ms)
      select customer_id,channel,scope_id,id,'{use}','question','audio','ready',received_at,expires_at,'local-v1','test',{len(wave_bytes)},decode('{audio_sha}','hex'),received_at,'{obj}','v1','audio/wav',100 {base};commit;""")
    exercise_roles(db)
    with tempfile.TemporaryDirectory(dir=root,prefix="restore-evidence-") as temp:
        temp=Path(temp)
        backup=temp/"snapshot.dump"
        pg("pg_dump", db, "-Fc", "-f", str(backup))
        (temp/"object-backup.wav").write_bytes(wave_bytes)
        # This control becomes effective AFTER the backup. Keep the authoritative cutoff outside it.
        control_sql = f"""insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
          select customer_id,channel,scope_id,extensions.digest(id::text,'sha256'),'archive',2,'2027-02-01','2028-02-01','fixture_verified_removal',
          '{uuid.uuid4()}' {base}"""
        pg("pg_restore", restored, "--exit-on-error", str(backup))
        before, after=inventory(db), inventory(restored)
        check("all local table, sequence and view rows match", before==after, True)
        check("all schema definitions ACL policies constraints functions and sequences match",schema_digest(restored),schema_digest(db))
        write_matrix(after)
        report["matchedRelations"]=len(after)
        report["legacyVsPrivate"]={schema:sum(n.startswith(schema+".") for n in after) for schema in ("public","hi","auth")}
        exercise_roles(restored)
        check("restored old sessions and fresh device switch",lab.query(restored,"select count(*) filter(where email='carol@example.invalid'),count(*) filter(where email='alice@example.invalid'),count(*) filter(where email='dora@example.invalid') from hommio_device_session"),"0|1|1")
        check("original encrypted text round trip",lab.query(restored,f"select extensions.pgp_sym_decrypt(text_ciphertext,'{key}')='{text_value}' and extensions.digest('{text_value}','sha256')=digest from hi.utterance_source where kind='text' and archive_use_id='{use}'"),"t")
        digest=lab.query(restored,f"select encode(digest,'hex') from hi.utterance_source where kind='audio' and archive_use_id='{use}'")
        local_copy=temp/"restored-object.wav"
        def verified(file):
            return file.exists() and hashlib.sha256(file.read_bytes()).hexdigest()==digest
        check("missing local audio is not ready for delivery",verified(local_copy),False)
        local_copy.write_bytes(b"invalid")
        check("altered local audio is not ready for delivery",verified(local_copy),False)
        local_copy.write_bytes((temp/"object-backup.wav").read_bytes())
        check("original WAV bytes matched to restored version digest",verified(local_copy),True)
        lab.query(db, control_sql)
        control=temp/"post-backup-control.sql"
        pg("pg_dump", db, "--data-only", "--table=hi.tombstone", "--inserts", "-f", str(control))
        old_count=lab.query(restored,"select count(*) from hi.tombstone")
        # The local fixture has no pre-backup cutoff. A real incremental export must de-duplicate.
        check("pre-cutoff backup contained no marker",old_count,"0")
        lab.query(restored,control.read_text())
        purge=f"""update hi.utterance_source a set state='deleted',text_ciphertext=null,object_key=null,object_version=null
          from hi.tombstone t where (a.customer_id,a.channel,a.scope_id)=(t.customer_id,t.channel,t.scope_id)
          and extensions.digest(a.receipt_id::text,'sha256')=t.target_digest and t.purpose='archive'
          and t.cut_at <= timestamptz '2027-02-02' and a.archive_use_id='{use}' and a.state<>'deleted' returning a.id"""
        check("apply verified later removal to both restored sources",len(lab.query(restored,purge).splitlines()),2)
        local_copy.unlink()
        check("reapply does not duplicate removal",lab.query(restored,purge),"")
        check("restored archive closed after cutoff",lab.query(restored,f"select count(*) from hi.utterance_source where archive_use_id='{use}' and (state<>'deleted' or text_ciphertext is not null or object_key is not null)"),"0")
        check("local audio absent after cutoff",local_copy.exists(),False)
    print(json.dumps({k:report[k] for k in ("matchedRelations","legacyVsPrivate","restoredDatabase")}))


if __name__=="__main__":
    main()
