package com.labbuddy.identity.repository;

import org.springframework.stereotype.Repository;
import org.springframework.jdbc.core.JdbcTemplate;

@Repository
public class ThrottleRepository {
    private final JdbcTemplate db;
    public ThrottleRepository(IdentityRepository identity) { this.db=identity.db; }

    public int reserve(String bucket, int cap) {
        int reserved = db.update("""
            insert into login_limits(bucket,attempts,updated_at) values (?,1,now())
            on conflict (bucket) do update set
              attempts=case when login_limits.updated_at<now()-interval '15 minutes'
                            then 1 else login_limits.attempts+1 end,
              blocked_until=case when login_limits.updated_at>=now()-interval '15 minutes'
                 and login_limits.attempts+1>=? then now()+
                 (interval '1 second' * power(2,least(8,login_limits.attempts+1-?))) end,
              updated_at=now()
            where login_limits.blocked_until is null or login_limits.blocked_until<=now()
            """, bucket, cap, cap);
        if (reserved == 0) return db.queryForObject("""
            select greatest(1,ceil(extract(epoch from blocked_until-now())))::integer
            from login_limits where bucket=?
            """, Integer.class, bucket);
        return 0;
    }

    public void success(String bucket, String address) {
        db.update("update login_limits set attempts=greatest(0,attempts-1) where bucket=?",address);
        db.update("delete from login_limits where bucket=?",bucket);
    }
}
