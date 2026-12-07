#!/usr/bin/env bash
# Six simultaneous sessions request 200p each; exactly floor(dailyCap/200) may win and reserved <= cap.
set -u
PSQL="${PSQL:?set PSQL to a psql command line with connection args}"
$PSQL -qc "update spending_policies set protected_reserve=0, min_operating_buffer=0, max_cost_per_request=400, max_concurrent=10 where ledger='SIMULATION'; delete from spending_reservations;" 2>/dev/null || true
for i in 1 2 3 4 5 6 7 8 9 10; do
  ( $PSQL -tAc "select treasury_reserve_spend('SIMULATION','race-$RANDOM-$i','AI_PROCESSING','gemini',200,'DISCRETIONARY','ai:race','AI')" >/dev/null 2>/tmp/claude-0/s/270401734780/scratchpad/race_$i.err; echo $? > /tmp/claude-0/s/270401734780/scratchpad/race_$i.rc ) &
done
wait
ok=$(cat /tmp/claude-0/s/270401734780/scratchpad/race_*.rc | grep -c '^0$')
cap=$($PSQL -tAc "select daily_cap_for_capital(account_balance('SIMULATION','BANK_SETTLED'))")
want=$(( cap / 200 )); [ "$want" -gt 10 ] && want=10
sum=$($PSQL -tAc "select coalesce(sum(max_cost_paise),0) from spending_reservations where status='ACTIVE'")
echo "cap=${cap}p winners=$ok (expected $want) reserved=${sum}p"
[ "$sum" -le "$cap" ] && [ "$ok" -eq "$want" ] && echo RACE OK || { echo RACE FAILED; exit 1; }
