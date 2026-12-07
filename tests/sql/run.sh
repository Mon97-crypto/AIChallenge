#!/usr/bin/env bash
# Usage: PSQL="psql -h HOST -p PORT -U USER -d DB" tests/sql/run.sh   (DB must be freshly migrated)
set -eu
: "${PSQL:?set PSQL}"
here="$(cd "$(dirname "$0")" && pwd)"
out=$($PSQL -v ON_ERROR_STOP=1 -c "select treasury_post('SIMULATION','X','bad-1','','t','[{\"account\":\"BANK_SETTLED\",\"debit\":5}]'::jsonb)" 2>&1 || true)
echo "$out" | grep -q "unbalanced ledger transaction" || { echo "FAIL: unbalanced tx was accepted: $out"; exit 1; }
echo "ok: unbalanced ledger transaction rejected at commit"
$PSQL -q -v ON_ERROR_STOP=1 -f "$here/treasury_invariants.sql" | grep -v -E '^\s*$|t_expect_denied|^-+$|\(1 row\)'
PSQL="$PSQL" "$here/race.sh"
$PSQL -q -v ON_ERROR_STOP=1 -f "$here/zero_shutdown.sql" | grep -v -E '^\s*$'
