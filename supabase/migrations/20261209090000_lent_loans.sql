-- Uitgeleend geld: een leningdeel mag een negatieve hoofdsom hebben. Rente en aflossingen
-- op zo'n deel worden ook negatief opgeslagen (ontvangen), zodat saldo en totalen netto
-- kloppen. Alleen 0 is niet toegestaan.

-- Oude checks (> 0 / >= 0) opzoeken op definitie, zodat de automatisch gegenereerde
-- namen niet uitmaken.
do $$
declare
  c record;
begin
  for c in
    select con.conrelid::regclass as tbl, con.conname
    from pg_constraint con
    where con.contype = 'c'
      and con.conrelid in ('public.loan_parts'::regclass, 'public.payment_lines'::regclass)
      and (
        pg_get_constraintdef(con.oid) ~ '\(principal_cents > 0\)'
        or pg_get_constraintdef(con.oid) ~ '\(interest_cents >= 0\)'
        or pg_get_constraintdef(con.oid) ~ '\(principal_cents >= 0\)'
      )
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;

alter table public.loan_parts
  add constraint loan_parts_principal_cents_nonzero check (principal_cents <> 0);

alter table public.payment_lines
  add constraint payment_lines_amount_nonzero check (interest_cents <> 0 or principal_cents <> 0);
