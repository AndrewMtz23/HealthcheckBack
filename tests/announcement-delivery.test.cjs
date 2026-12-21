const {test}=require('node:test'),assert=require('node:assert/strict');
const {AnnouncementDeliveryWorker}=require('../services/notification-service/dist/services/announcement-delivery-worker');
test('announcement delivery stays paused when versioned tables are absent',async()=>{
 const queries=[];const pool={connect:async()=>({query:async(sql)=>{queries.push(sql);if(sql.includes('to_regclass'))return {rows:[{announcements:null,emails:null}]};return {rows:[]};},release(){}})};
 const worker=new AnnouncementDeliveryWorker({pool,send:async()=>{throw Error('SMTP must not run');}});
 assert.deepEqual(await worker.runOnce(),{ready:false});assert.equal(queries.length,2);
});
test('worker lock contention does not publish or send',async()=>{
 const pool={connect:async()=>({query:async(sql)=>sql.includes('to_regclass')?{rows:[{announcements:'system_announcements',audience:'system_announcement_audience',reads:'system_announcement_reads',emails:'system_announcement_emails',totals:'system_announcement_email_totals'}]}:sql.includes('pg_try_advisory_lock')?{rows:[{locked:false}]}:{rows:[]},release(){}})};
 const worker=new AnnouncementDeliveryWorker({pool,send:async()=>{throw Error('should not send');}});
 assert.deepEqual(await worker.runOnce(),{ready:true,busy:true});
});

test('ambiguous SMTP acceptance stays uncertain and is never marked sent',async()=>{
 const client={query:async sql=>sql.startsWith('SELECT')?{rows:[{
  id:1,email:'user@example.invalid',activo:true,status:'published',title:'Test',body:'Synthetic'
 }]}:{rows:[]}};
 const worker=new AnnouncementDeliveryWorker({send:async()=>({accepted:'bad',rejected:[]})});
 assert.equal(await worker.deliverOne(client,{announcement_id:'1',usuario_id:1,attempts:1}),'uncertain');
});

test('invalid PostgreSQL recipient data never reaches SMTP', async()=>{
 const current={id:1,email:['user@example.invalid'],activo:true,status:'published',title:'Test',body:'Synthetic'};
 const client={query:async sql=>sql.startsWith('SELECT')?{rows:[current]}:{rows:[]}};
 let calls=0;
 const worker=new AnnouncementDeliveryWorker({send:async()=>{calls++;}});
 await worker.deliverOne(client,{announcement_id:'1',usuario_id:1,attempts:1});
 assert.equal(calls,0);
 const {DeliveryWorker}=require('../services/notification-service/dist/services/delivery-worker');
 const news=new DeliveryWorker({send:async()=>{calls++;}});
 assert.equal(news.eligible(current,{tipo_notificacion:'email',recibir_notificaciones:true,frecuencia_notificaciones:'diaria'}),false);
});
