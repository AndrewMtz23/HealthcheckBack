import type { Pool, PoolClient } from 'pg';
import type { Recipient, Announcement, Send, Outcome, RunStatus } from '../types/delivery';
import { DeliveryAudit, writeAudit, systemEvent } from './audit';
import { retryOutcome, smtpAccepted, isAddress } from './delivery-policy';

type Schema = Record<'announcements' | 'audience' | 'reads' | 'emails' | 'totals', string | null>;
interface Account extends Recipient { id: number; activo: boolean }
interface Claim { announcement_id: string; usuario_id: number; attempts: number }
interface Current extends Account, Announcement { status: string; expires_at: Date | null }

interface Options { pool: Pool; send: Send<Announcement>; now?: () => Date; frontendUrl?: string }

class AnnouncementDeliveryWorker {
  private readonly pool: Pool;
  private readonly send: Send<Announcement>;
  private readonly now: () => Date;
  private readonly frontendUrl: string;
  constructor({pool,send,now=()=>new Date(),frontendUrl='http://localhost:3000'}: Options) { this.pool=pool;this.send=send;this.now=now;this.frontendUrl=frontendUrl; }
  async runOnce({deliver=true}={}): Promise<RunStatus> {
    const client=await this.pool.connect();let locked=false;const audit=new DeliveryAudit(client);
    try {
      const schema=(await client.query<Schema>("SELECT to_regclass('system_announcements') AS announcements,to_regclass('system_announcement_audience') AS audience,to_regclass('system_announcement_reads') AS reads,to_regclass('system_announcement_emails') AS emails,to_regclass('system_announcement_email_totals') AS totals")).rows[0];
      if(!schema?.announcements||!schema.audience||!schema.reads||!schema.emails||!schema.totals)return {ready:false};
      locked=(await client.query<{locked: boolean}>('SELECT pg_try_advisory_lock(734251,7) AS locked')).rows[0].locked;
      if(!locked)return {ready:true,busy:true};
      await client.query("UPDATE system_announcement_emails SET state='uncertain',error_code='WORKER_INTERRUPTED',updated_at=now() WHERE state='sending'");
      await this.publishDue(client);
      if(deliver) {
        for(;;) {
          await client.query('BEGIN');
          const row=(await client.query<Claim>("UPDATE system_announcement_emails SET state='sending',attempts=attempts+1,updated_at=now() WHERE (announcement_id,usuario_id)=(SELECT e.announcement_id,e.usuario_id FROM system_announcement_emails e JOIN system_announcements a ON a.id=e.announcement_id WHERE e.state IN ('queued','retry') AND e.available_at<=now() AND a.status='published' AND (a.expires_at IS NULL OR a.expires_at>now()) ORDER BY e.available_at,e.announcement_id,e.usuario_id FOR UPDATE OF e SKIP LOCKED LIMIT 1) RETURNING *")).rows[0];
          if(!row){await client.query('COMMIT');break;}
          await audit.start();
          await client.query('COMMIT');
          audit.record(await this.deliverOne(client,row));
        }
      }
      await audit.finish();
      return {ready:true,busy:false};
    } finally { try{await client.query('ROLLBACK');if(locked)await client.query('SELECT pg_advisory_unlock(734251,7)');client.release();}catch(error){client.release(error instanceof Error ? error : true);} }
  }
  async publishDue(client: PoolClient): Promise<void> {
    await client.query('BEGIN');
    try {
      const expired=(await client.query<{id: string}>("UPDATE system_announcements SET status='expired' WHERE status IN ('published','scheduled') AND expires_at<=now() RETURNING id")).rows.map(row=>row.id);
      if(expired.length)await client.query("UPDATE system_announcement_emails SET state='cancelled',error_code='ANNOUNCEMENT_EXPIRED',updated_at=now() WHERE announcement_id=ANY($1::bigint[]) AND state IN ('queued','retry')",[expired]);
      await client.query("DELETE FROM system_announcement_reads r USING system_announcements a WHERE a.id=r.announcement_id AND a.expires_at IS NOT NULL AND a.expires_at<=now()-interval '90 days'");
      await client.query("DELETE FROM system_announcement_audience au USING system_announcements a WHERE a.id=au.announcement_id AND a.expires_at IS NOT NULL AND a.expires_at<=now()-interval '90 days'");
      await client.query("DELETE FROM system_announcement_emails e USING system_announcements a WHERE a.id=e.announcement_id AND a.published_at<=now()-interval '12 months'");
      const due=(await client.query<{id: string}>("SELECT id FROM system_announcements WHERE status='scheduled' AND publish_at<=now() AND (expires_at IS NULL OR expires_at>now()) ORDER BY publish_at,id FOR UPDATE")).rows;
      for(const {id} of due) {
        const published=(await client.query<{id: string}>("UPDATE system_announcements SET status='published',published_at=now() WHERE id=$1 AND status='scheduled' RETURNING id",[id])).rows[0];
        if(published){await writeAudit(client,systemEvent('ANNOUNCEMENT_PUBLISH','success',id));await client.query("INSERT INTO system_announcement_audience(announcement_id,usuario_id,email_eligible) SELECT $1,id,(email IS NOT NULL AND btrim(email)<>'') FROM usuarios WHERE activo=true ON CONFLICT DO NOTHING",[id]);const count=(await client.query<{total: number}>('SELECT count(*)::int AS total FROM system_announcement_audience WHERE announcement_id=$1',[id])).rows[0];await client.query('UPDATE system_announcements SET audience_count=$2 WHERE id=$1',[id,count.total]);await client.query("INSERT INTO system_announcement_emails(announcement_id,usuario_id) SELECT announcement_id,usuario_id FROM system_announcement_audience WHERE announcement_id=$1 AND email_eligible ON CONFLICT DO NOTHING",[id]);}
      }
      await client.query('COMMIT');
    } catch(error){await client.query('ROLLBACK');throw error;}
  }
  async deliverOne(client: PoolClient, row: Claim): Promise<Outcome['state'] | undefined> {
    await client.query('BEGIN');
    try {
      const current=(await client.query<Current>("SELECT u.id,u.nombre,u.email,u.activo,a.title,a.body,a.status,a.expires_at FROM usuarios u JOIN system_announcements a ON a.id=$1 WHERE u.id=$2 FOR UPDATE OF u,a",[row.announcement_id,row.usuario_id])).rows[0];
      if(current?.activo !== true || !isAddress(current.email) || current.status !== 'published'
          || typeof current.title !== 'string' || typeof current.body !== 'string'
          || (current.expires_at && new Date(current.expires_at) <= this.now())) {
        await client.query("UPDATE system_announcement_emails SET state='cancelled',error_code='ACCOUNT_OR_ANNOUNCEMENT_INACTIVE',updated_at=now() WHERE announcement_id=$1 AND usuario_id=$2",[row.announcement_id,row.usuario_id]);await client.query('COMMIT');return;
      }
      let outcome: Outcome;
      try {
        const result=await this.send({id:current.id,nombre:current.nombre,email:current.email},current,`<healthcheck-announcement-${row.announcement_id}-${row.usuario_id}@notifications.healthcheck.invalid>`);
        if(!smtpAccepted(result))throw {responseCode:550};
        outcome={state:'sent',code:null,delay:0};
      } catch(error){outcome=retryOutcome(error,row.attempts);}
      const available=new Date(this.now().getTime()+outcome.delay);
      await client.query('UPDATE system_announcement_emails SET state=$3,error_code=$4,available_at=$5,sent_at=$6,updated_at=now() WHERE announcement_id=$1 AND usuario_id=$2',[row.announcement_id,row.usuario_id,outcome.state,outcome.code,available,outcome.state==='sent'?this.now():null]);
      await client.query('COMMIT');
      return outcome.state;
    } catch(error){try{await client.query('ROLLBACK');}catch{} throw error;}
  }
}
export {AnnouncementDeliveryWorker};
