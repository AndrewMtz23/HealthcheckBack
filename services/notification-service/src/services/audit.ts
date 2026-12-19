import type { PoolClient } from 'pg';
import type { DeliveryState } from '../types/delivery';

interface AuditEvent { actor_type: string; request_id: string }
type Action = 'DELIVERY_RUN' | 'ANNOUNCEMENT_PUBLISH';
type Outcome = 'started' | 'success' | 'failure';
type EntityId = string | number | null;
type Metadata = Record<string, string | number>;
const {event}: {
  event(req: {headers: object; socket: object}, service: 'notifications', action: Action,
        id: EntityId, metadata: Metadata, outcome: Outcome): AuditEvent;
} = require('../../../../shared/audit/runtime.cjs');
const {validate}: {validate(value: AuditEvent): {ok: boolean}} = require('../../../../shared/audit/index.cjs');
async function writeAudit(client: PoolClient, value: AuditEvent): Promise<void>{
 if(process.env.AUDIT_ENABLED!=='true')return;
 if(!validate(value).ok)throw Error('Invalid audit event');
 try{await client.query('SELECT record_system_log($1::jsonb)',[JSON.stringify(value)]);}catch{throw Error('AUDIT_WRITE_FAILED');}
}
function systemEvent(action: Action, outcome: Outcome, id: EntityId = null, metadata: Metadata = {}, requestId?: string): AuditEvent{
 const value=event({headers:{},socket:{}},'notifications',action,id,metadata,outcome);
 value.actor_type='system';if(requestId)value.request_id=requestId;
 return value;
}
class DeliveryAudit {
 private started: AuditEvent | null = null;
 private count = 0;
 private failed = 0;
 constructor(private readonly client: PoolClient) {}
 async start(): Promise<void>{if(this.started)return;this.started=systemEvent('DELIVERY_RUN','started');await writeAudit(this.client,this.started);}
 record(state: DeliveryState | undefined): void{if(state==='sent')this.count++;else if(state)this.failed++;}
 async finish(failed=false): Promise<void>{
  if(!this.started)return;
  await writeAudit(this.client,systemEvent('DELIVERY_RUN',failed||this.failed?'failure':'success',null,{count:this.count,failed_count:this.failed,...(this.count?{transport_status:'accepted_by_smtp'}:{})},this.started.request_id));
 }
}
export {writeAudit,systemEvent,DeliveryAudit};
