"""Run against only the local h02t Docker profile. No storage bytes or persistent fixtures."""
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
package = root / 'supabase/intelligence'
checks = [package / 'first-store' / name for name in ['action-permission.sql', 'storage.sql']]
checks += [package / 'p0a-v1' / 'originals.sql', package / 'first-store' / 'quikr.sql',
           package / 'first-store' / 'audio-turn.sql', root / 'tests/intelligence/first-store-audio.sql']
sql = '\n'.join(line for f in checks for line in f.read_text().splitlines()
                if line.strip().lower() not in ('begin;', 'commit;'))
socket = Path.home() / '.colima/h02t/docker.sock'
subprocess.run(['docker','--host',f'unix://{socket}','exec','-i','supabase_db_h02t-handson','psql',
                '-XqAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'],
               input='begin;\n'+sql+'\nrollback;', text=True, check=True, stdout=subprocess.DEVNULL)
print('PASS: local original reservation, confirmation, final transcript, wrong session, immutable replay and independent coupon intent (rolled back).')
