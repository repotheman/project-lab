-- Avoid compilation overhead on the bounded interactive queue, without changing session defaults.
ALTER FUNCTION synthetic_laboratory_bucket(text,text,uuid,date,date,boolean,integer) SET jit=off;
