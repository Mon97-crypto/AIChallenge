\set ON_ERROR_STOP on
-- Run LAST (it latches SIMULATION into WIND_DOWN). Drain remaining cash through an obligation payout.
do $$ declare cash bigint; begin
  cash := account_balance('SIMULATION','BANK_SETTLED');
  assert cash > 0, 'precondition: cash positive';
  assert (select shutdown_latched from operating_state where ledger='SIMULATION') = false, 'precondition: not latched';
  perform treasury_post('SIMULATION','REFUND_OBLIGATION','zero-ro','','t', jsonb_build_array(jsonb_build_object('account','REVENUE_SALES','debit',cash),jsonb_build_object('account','LIAB_REFUNDS','credit',cash)));
  perform treasury_post('SIMULATION','REFUND_PAID','zero-rp','','t', jsonb_build_array(jsonb_build_object('account','LIAB_REFUNDS','debit',cash),jsonb_build_object('account','BANK_SETTLED','credit',cash)));
  assert account_balance('SIMULATION','BANK_SETTLED') = 0;
  assert (select mode from operating_state where ledger='SIMULATION') = 'WIND_DOWN', 'must wind down at zero';
  assert (select shutdown_latched from operating_state where ledger='SIMULATION'), 'must latch';
  assert exists (select 1 from system_alerts where code='ZERO_CAPITAL_SHUTDOWN');
end $$;
do $$ begin
  begin perform treasury_reserve_spend('SIMULATION','after-zero','AI_PROCESSING','gemini',10,'DISCRETIONARY','ai:x','AI'); raise exception 'spend allowed after zero';
  exception when others then assert sqlerrm like '%DENIED%', sqlerrm; end;
end $$;
\echo ZERO-CAPITAL SHUTDOWN OK
