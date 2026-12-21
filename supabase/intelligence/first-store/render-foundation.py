"""Emit a single transactional migration for an empty hi schema. Does not connect to a DB."""
import re
from pathlib import Path

baseline = Path(__file__).resolve().parents[3] / 'docs/intelligence/2026-12-17'

def body(name):
    source = (baseline / name).read_text()
    boundaries = list(re.finditer(r'^\s*(begin|commit);\s*$', source, re.MULTILINE | re.IGNORECASE))
    if [m.group(1).lower() for m in boundaries] != ['begin', 'commit']:
        raise ValueError(f'Unexpected transaction structure in {name}')
    return source[boundaries[0].end():boundaries[1].start()]

def render():
    return '\n'.join((
        "begin;\nset local lock_timeout='3s';\nset local statement_timeout='60s';",
        body('candidate-foundation.sql'), body('candidate-profile-membership.sql'),
        body('candidate-product-lifecycle.sql'), body('candidate-variant-lifecycle.sql'),
        Path(__file__).with_name('partitions.sql').read_text(),
        'select hi.ensure_first_store_partitions();\ncommit;'))

if __name__ == '__main__':
    print(render())
