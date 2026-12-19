const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const mongoose=require('mongoose');
const ConnectionString=require('mongodb-connection-string-url').default;
const {MongoClient}=mongoose.mongo;
// Read the test connection before loading the server. This script requires an isolated test deployment.
const uri=require('dotenv').parse(fs.readFileSync(path.join(__dirname, '../.env'))).MONGODB_URI;
const name='sb_uc4_p8_'+randomUUID().replaceAll('-','').slice(0,20);
const options={serverSelectionTimeoutMS:8000,connectTimeoutMS:8000};
// Pause one operation until the competing operation has reached the intended point.
const hold=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {resolve,promise};};
// Keep diagnostic output useful without printing connection details.
function safe(error){return [error.name,Number.isInteger(error.code)?error.code:'',error.stack?.match(/\[stdin\]:\d+:\d+/)?.[0]??''].filter(Boolean).join(' ');}
// Run the HTTP checks against a separate database and clean up only the verified test records.
async function main(){
    if(!uri)throw Error('Missing configuration');
    const client=new MongoClient(uri,options);
    const db=client.db(name), marker=db.collection('phase8_marker'), tag=randomUUID();
    let owned=false,server,passed=0,failed=0;
    assert.match(name,/^sb_uc4_p8_[a-f0-9]{20}$/);
    assert.notEqual(name,client.db().databaseName);
    try{
        // Require an empty database before creating the marker used to verify ownership during cleanup.
        await client.connect();
        assert.equal((await db.listCollections({},{nameOnly:true}).toArray()).length,0);
        await marker.insertOne({_id:tag});
        owned=true;
        // Scope the actual startup URI before loading the application or initializing models.
        const scoped = new ConnectionString(uri);
        const authSource = client.options.credentials?.source;
        scoped.pathname = '/' + name;
        if (authSource && !scoped.searchParams.has('authSource')) {
            scoped.searchParams.set('authSource', authSource);
        }
        scoped.searchParams.set('serverSelectionTimeoutMS', '8000');
        const isolatedUri = scoped.toString();
        const probe = new MongoClient(isolatedUri, options);
        try {
            assert.equal(probe.db().databaseName, name);
            assert.ok(await probe.db().collection('phase8_marker').findOne({ _id: tag }));
        } finally { await probe.close(); }
        process.env.MONGODB_URI = isolatedUri;
        // Give this server a temporary signing key and a connection scoped to the test database.
        process.env.JWT_SECRET = randomBytes(32).toString('hex');
        const { startServer } = require('../server');
        server = await startServer({ port: 0, host: '127.0.0.1' });
        assert.equal(mongoose.connection.db.databaseName, name);
        const User=require('../models/User');
        const Listing=require('../models/TutoringListing');
        const Session=require('../models/SessionRequest');
        const {Notification,eventTypes}=require('../models/Notification');
        const protection=require('../services/bookingProtection');
        const service=require('../services/notificationService');
        const base='http://127.0.0.1:'+server.address().port+'/api';
        const bookings='/session-requests';
        const tokens = new Map();
        // Create a test account and save its login token for later authenticated requests.
        async function makeUser(name) {
            const email = randomUUID() + '@example.test';
            const password = randomBytes(16).toString('hex');
            // Send credentials through the real route and verify its HTTP status.
            async function authenticate(operation, payload, expectedStatus) {
                const response = await fetch(base + '/auth/' + operation, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                assert.equal(response.status, expectedStatus);
                return response.json();
            }
            await authenticate('register', { name, email, password }, 201);
            const loggedIn = await authenticate('login', { email, password }, 200);
            const account = await User.findOne({ email }).select('_id').lean();
            assert.ok(account);
            tokens.set(String(account._id), loggedIn.token);
            return account._id;
        }
        const tutor=await makeUser('Tutor'), student=await makeUser('Student'), observer=await makeUser('Observer');
        // Place a test slot a chosen number of minutes away from the current time.
        const currentTime=Date.now(), at=offset=>new Date(currentTime+offset*60000);
        // Save an isolated listing whose slots the different booking scenarios can share.
        async function listing(title,starts,owner=tutor){
            return Listing.create({tutor:owner,title,subject:'Math',description:'Final audit disposable test',mode:'Online',
                availableSlots:starts.map(start=>({startsAt:at(start),endsAt:at(start+20)}))});
        }
        // Send a real HTTP request with the selected account token and return both status and parsed JSON.
        async function call(method,path,actor,body){
            const headers={Authorization:'Bearer '+tokens.get(String(actor))};
            if(body)headers['Content-Type']='application/json';
            const res=await fetch(base+path,{method,headers,body:body?JSON.stringify(body):undefined});
            return {status:res.status,body:await res.json()};
        }
        // Ask the server to reserve a specific slot as the chosen student.
        const create=(l,index=0,actor=student)=>call('POST',bookings,actor,{listingId:String(l._id),slotId:String(l.availableSlots[index]._id)});
        // Request another slot for the existing booking without creating a second request.
        const move=(record,l,index,actor=student)=>call('PATCH',bookings+'/'+record._id+'/reschedule',actor,{slotId:String(l.availableSlots[index]._id)});
        // Exercise cancellation using the selected actor's token.
        const cancel=(record,actor=student)=>call('PATCH',bookings+'/'+record._id+'/cancel',actor);
        // Send the status and revision the tutor saw so conflicting edits can be detected.
        const tutorChange=(record,status,actor=tutor)=>call('PATCH',bookings+'/'+record._id+'/status',actor,{
            status, expectedSlotId:String(record.slotId),expectedStatus:record.status,expectedVersion:record.__v??0
        });
        // Read alerts in revision order to compare the stored history with the sequence of actions.
        const notes=record=>Notification.find({sessionRequest:record._id}).sort({requestVersion:1}).lean();
        // Count the result of each scenario separately so one failure does not hide later checks.
        async function check(name,fn){
            try{await fn();passed++;console.log('PASS',name);}
            catch(error){failed++;console.log('FAIL',name,safe(error));
                if(Number.isInteger(error.expected)&&Number.isInteger(error.actual))console.log('Expected',error.expected,'observed',error.actual);}
        }
        // Verify the expected response before returning the booking to the next step.
        const success=async (result,status)=>{const res=await result;assert.equal(res.status,status);return res.body.sessionRequest??res.body.request;};
        // Compare recipients and revisions and check that retries have not duplicated the event keys.
        const verifyEvents=async (record,expected)=>{
            const rows=await notes(record);
            assert.deepEqual(rows.map(row=>[row.type,String(row.recipient),row.requestVersion]),
                expected.map(([type,recipient,version])=>[type,String(recipient),version]));
            assert.equal(new Set(rows.map(row=>row.eventKey)).size,rows.length);
            return rows;
        };
        // Check the running server and indexes before relying on them for the booking scenarios.
        await check('Real server startup, health, indexes, registration and login', async () => {
            const health = await fetch(base + '/health');
            assert.equal(health.status, 200);
            assert.deepEqual(await health.json(), { status: 'ok' });
            const indexes = await Notification.collection.indexes();
            assert.ok(indexes.some(index => index.unique && index.key.eventKey === 1));
            const me = await call('GET', '/auth/me', student);
            assert.equal(me.status, 200);
            assert.equal(me.body.user.id, String(student));
            const guest = await fetch(base + '/notifications');
            assert.equal(guest.status, 401);
        });
        // Exercise the owner routes in order and confirm that deleting the unused listing removes its document.
        await check('UC2 listing create, edit, deactivate, reactivate and delete', async () => {
            const data = { title: 'Audit listing', subject: 'Math', description: 'Isolated fixture', mode: 'Online',
                availableSlots: [{ startsAt: at(600), endsAt: at(620) }] };
            const created = await call('POST', '/listings', tutor, data);
            assert.equal(created.status, 201);
            const listingId = created.body.listing._id;
            const path = '/listings/' + listingId;
            assert.equal((await call('PUT', path, tutor, { ...data, title: 'Edited audit listing' })).status, 200);
            assert.equal((await Listing.findById(listingId).lean()).title, 'Edited audit listing');
            assert.equal((await call('PATCH', path + '/deactivate', tutor)).status, 200);
            assert.equal((await Listing.findById(listingId).lean()).isActive, false);
            assert.equal((await call('PATCH', path + '/reactivate', tutor)).status, 200);
            assert.equal((await call('DELETE', path, tutor)).status, 200);
            assert.equal(await Listing.findById(listingId).lean(), null);
        });
        // Follow a single request through both participants' actions and compare alerts with the stored revisions.
        await check('Full HTTP lifecycle creates, accepts, reschedules, re-accepts and cancels with correct event recipients',async()=>{
            const created = await call('POST', '/listings', tutor, { title: 'Lifecycle', subject: 'Math',
                description: 'Isolated fixture', mode: 'Online',
                availableSlots: [30,60,90].map(start => ({ startsAt: at(start), endsAt: at(start+20) })) });
            assert.equal(created.status, 201);
            const l = await Listing.findById(created.body.listing._id);
            let record=await success(create(l),201);
            assert.equal(record.scheduledEndAt,l.availableSlots[0].endsAt.toISOString());
            const requestId=record._id;
            record=await success(tutorChange(record,'Accepted'),200);
            record=await success(move(record,l,1),200);
            assert.equal(record._id,requestId);
            assert.equal(record.status,'Pending');
            assert.equal(record.scheduledEndAt,l.availableSlots[1].endsAt.toISOString());
            record=await success(tutorChange(record,'Accepted'),200);
            record=await success(cancel(record),200);
            assert.equal(record.status,'Cancelled');
            assert.equal(record.scheduledEndAt,l.availableSlots[1].endsAt.toISOString());
            assert.equal((await cancel(record)).status,400);
            const rows=await verifyEvents(record,[
                [eventTypes.REQUESTED,tutor,0],[eventTypes.ACCEPTED,student,1],[eventTypes.RESCHEDULED,tutor,2],
                [eventTypes.ACCEPTED,student,3],[eventTypes.CANCELLED,tutor,4]
            ]);
            assert.notEqual(rows[0].message,rows[2].message);
            assert.equal((await call('GET','/notifications/unread-count',tutor)).body.unreadCount,3);
            assert.equal((await call('GET','/notifications/unread-count',student)).body.unreadCount,2);
            assert.equal((await call('GET','/notifications/unread-count',observer)).body.unreadCount,0);
            assert.equal((await call('PATCH','/notifications/'+rows[0]._id+'/read',observer)).status,404);
        });
        // Insert an older record to exercise completion when the end must be recovered from the listing.
        await check('Separate rejection and completed legacy fixture produce student notifications',async()=>{
            const l=await listing('Rejection',[120]);
            const pending=await success(create(l),201);
            const rejected=await success(tutorChange(pending,'Rejected'),200);
            await verifyEvents(rejected,[[eventTypes.REQUESTED,tutor,0],[eventTypes.REJECTED,student,1]]);
            const past=await listing('Completion',[-90]);
            const s=past.availableSlots[0];
            const legacy=await Session.collection.insertOne({listing:past._id,student,slotId:s._id,scheduledAt:s.startsAt,status:'Accepted'});
            const done=await success(tutorChange({_id:legacy.insertedId,slotId:s._id,status:'Accepted'},'Completed'),200);
            assert.equal(done.scheduledEndAt,s.endsAt.toISOString());
            await verifyEvents(done,[[eventTypes.COMPLETED,student,1]]);
            const review = await call('POST','/reviews',student,{sessionRequest:done._id,tutor:String(tutor),rating:4,comment:'Isolated review'});
            assert.equal(review.status,201);
            const reviewPath='/reviews/'+review.body.review._id;
            assert.equal((await call('PUT',reviewPath,student,{rating:5,comment:'Edited review'})).status,200);
            assert.equal((await call('GET','/reviews/mine',student)).body.reviews.length,1);
            assert.equal((await call('DELETE',reviewPath,student)).status,200);
            assert.equal((await call('GET','/reviews/mine',student)).body.reviews.length,0);
        });
        // Book a released time to prove moving a request frees its previous slot.
        await check('Repeated reschedules generate separate events and release the previous exact slot',async()=>{
            const l=await listing('Repeat',[150,180,210]);
            let record=await success(create(l),201);
            record=await success(move(record,l,1),200);
            const refilled=await success(create(l,0,observer),201);
            assert.notEqual(refilled._id,record._id);
            record=await success(move(record,l,2),200);
            await verifyEvents(record,[[eventTypes.REQUESTED,tutor,0],[eventTypes.RESCHEDULED,tutor,1],[eventTypes.RESCHEDULED,tutor,2]]);
        });
        // Race two HTTP writes, then count reservations in MongoDB to check the final state.
        await check('Simultaneous requests and reschedule versus create enforce one exact-slot reservation',async()=>{
            const l=await listing('Parallel reservation',[240,270,300]);
            const requests=await Promise.all([create(l,0),create(l,0,observer)]);
            assert.deepEqual(requests.map(row=>row.status).sort(),[201,400]);
            assert.equal(await Session.countDocuments({listing:l._id,slotId:l.availableSlots[0]._id}),1);
            const first=requests.find(row=>row.status===201).body.sessionRequest;
            await verifyEvents(first,[[eventTypes.REQUESTED,tutor,0]]);
            const separate=await success(create(l,1),201);
            const res=await Promise.all([move(separate,l,2),create(l,2,observer)]);
            assert.equal(res.filter(r=>[200,201].includes(r.status)).length,1);
            assert.equal(res.filter(r=>r.status===400).length,1);
            assert.equal(await Session.countDocuments({listing:l._id,slotId:l.availableSlots[2]._id}),1);
        });
        // Control when each request enters the transaction to reproduce a decision made from an outdated screen.
        await check('Acceptance versus reschedule and cancellation rejects the older revision under the shared guard',async()=>{
            for(const action of ['reschedule','cancel']){
                const l=await listing('Guard race '+action,[340,370]);
                const record=await success(create(l),201);
                const reached=hold(), resume=hold();
                const wrapped=protection.withTutorBookingTransaction;
                let pause=true;
                // Hold one operation at the guard while the competing request advances.
                protection.withTutorBookingTransaction=async (...args)=>{
                    if(pause){pause=false;reached.resolve();await resume.promise;}
                    return wrapped(...args);
                };
                const studentAction=action==='reschedule'?move(record,l,1):cancel(record);
                try{
                    await Promise.race([reached.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('Race gate timeout')),8000).unref())]);
                    await success(tutorChange(record,'Accepted'),200);
                    resume.resolve();
                    assert.equal((await studentAction).status,409);
                    assert.equal((await Session.findById(record._id).lean()).__v,1);
                    await verifyEvents(record,[[eventTypes.REQUESTED,tutor,0],[eventTypes.ACCEPTED,student,1]]);
                }finally{resume.resolve();await studentAction;protection.withTutorBookingTransaction=wrapped;}
                assert.equal((await tutorChange(record,'Accepted')).status,409);
                const latest=await Session.findById(record._id).lean();
                await success(cancel(latest),200);
            }
        });
        // Trigger a real write failure and inspect both the booking and its alerts after rollback.
        await check('Booking and notification both roll back after real notification insert failures in all three operations',async()=>{
            const a=await listing('Rollback create',[420,450]);
            const b=await listing('Rollback updates',[460,490]);
            const pending=await success(create(b),201);
            for(const action of [()=>create(a),()=>move(pending,b,1),()=>cancel(pending)]){
                const notify=service.notifyBookingEvent;
                let staged;
                // Inject a notification failure inside the same database session as the booking change.
                service.notifyBookingEvent=async (data,session)=>{
                    await notify(data,session);
                    staged=await Notification.findOne({sessionRequest:data.requestId,type:data.type}).session(session).lean();
                    throw Error('Forced isolated rollback after insert');
                };
                try{assert.equal((await action()).status,500);}
                finally{service.notifyBookingEvent=notify;}
                assert.ok(staged);
                assert.equal(await Notification.findById(staged._id).lean(),null);
            }
            assert.equal(await Session.countDocuments({listing:a._id}),0);
            const current=await Session.findById(pending._id).lean();
            assert.equal(current.__v,0);
            assert.equal(current.status,'Pending');
            assert.equal(String(current.slotId),pending.slotId);
            await verifyEvents(pending,[[eventTypes.REQUESTED,tutor,0]]);
        });
        // Compare alerts before and after forbidden or conflicting requests to detect unintended writes.
        await check('Invalid/unauthorized actions emit no extra events and overlapping tutor approval still returns 409',async()=>{
            const l=await listing('Validation',[510,-30,540]);
            const record=await success(create(l),201);
            assert.equal((await create(l,1)).status,400);
            assert.equal((await create(l,2,tutor)).status,400);
            assert.equal((await move(record,l,2,observer)).status,403);
            assert.equal((await cancel(record,observer)).status,403);
            await verifyEvents(record,[[eventTypes.REQUESTED,tutor,0]]);
            await success(tutorChange(record,'Accepted'),200);
            const overlap=await listing('Overlap',[515]);
            const pending=await success(create(overlap),201);
            assert.equal((await tutorChange(pending,'Accepted')).status,409);
            await verifyEvents(pending,[[eventTypes.REQUESTED,tutor,0]]);
        });
        // Bypass model validation to simulate old data that no longer fits the current schema.
        await check('Damaged historical bookings reject with a fallback and roll back on notification failure', async () => {
            const l = await listing('Historical rejection', [-180]);
            const slotId = l.availableSlots[0]._id;
            for (const savedStart of [undefined, 'malformed date']) {
                const fields = { listing: l._id, student, slotId, status: 'Pending' };
                if (savedStart !== undefined) fields.scheduledAt = savedStart;
                const { insertedId } = await Session.collection.insertOne(fields);
                const pending = { ...fields, _id: insertedId };
                assert.equal((await tutorChange(pending, 'Accepted')).status, 409);
                assert.equal((await notes(pending)).length, 0);

                const notify = service.notifyBookingEvent;
                // Interrupt delivery during rejection and check whether the saved status also rolls back.
                service.notifyBookingEvent = async (event, session) => {
                    await notify(event, session);
                    assert.ok(await Notification.exists({ sessionRequest: insertedId }).session(session));
                    throw Error('Forced rollback after historical rejection notification');
                };
                try { assert.equal((await tutorChange(pending, 'Rejected')).status, 500); }
                finally { service.notifyBookingEvent = notify; }
                assert.equal((await Session.collection.findOne({ _id: insertedId })).status, 'Pending');
                assert.equal((await notes(pending)).length, 0);

                const rejected = await success(tutorChange(pending, 'Rejected'), 200);
                assert.equal(rejected.status, 'Rejected');
                const [notification] = await verifyEvents(rejected, [[eventTypes.REJECTED, student, 1]]);
                assert.match(notification.message, /The scheduled time is unavailable\.$/);
                assert.equal((await tutorChange(pending, 'Rejected')).status, 409);
                assert.equal((await notes(pending)).length, 1);
            }
            const fields = { listing: l._id, student, slotId, status: 'Accepted', scheduledAt: 'malformed date' };
            const { insertedId } = await Session.collection.insertOne(fields);
            const accepted = { ...fields, _id: insertedId };
            assert.equal((await tutorChange(accepted, 'Completed')).status, 409);
            assert.equal((await notes(accepted)).length, 0);
        });
        // Remove the listing relationship to check that cancellation avoids guessing the missing tutor.
        await check('Orphaned future booking cancels without inventing a recipient', async () => {
            const l = await listing('Historical listing', [680]);
            const pending = await success(create(l), 201);
            await Listing.deleteOne({ _id: l._id });
            assert.equal((await cancel(pending, observer)).status, 403);
            const cancelled = await success(cancel(pending), 200);
            assert.equal(cancelled.__v, 1);
            assert.equal(cancelled.status, 'Cancelled');
            assert.equal(cancelled.scheduledEndAt, pending.scheduledEndAt);
            await verifyEvents(cancelled, [[eventTypes.REQUESTED, tutor, 0]]);
        });
        // Use a malformed stored date to check the server does not incorrectly assume a free time.
        await check('Invalid BSON start on a historical booking blocks a new approval', async () => {
            const isolatedTutor = await makeUser('Schedule audit tutor');
            const legacy = await listing('Damaged historical interval', [-100], isolatedTutor);
            await Session.collection.insertOne({
                student, listing: legacy._id, slotId: legacy.availableSlots[0]._id,
                status: 'Completed', scheduledAt: 'invalid historical date'
            });
            const candidate = await listing('New request under damaged history', [720], isolatedTutor);
            const pending = await success(create(candidate), 201);
            assert.equal((await tutorChange(pending, 'Accepted', isolatedTutor)).status, 409);
            await verifyEvents(pending, [[eventTypes.REQUESTED, isolatedTutor, 0]]);
        });
        // Use two different listings for one tutor so the check exercises the tutor guard across listings.
        await check('Simultaneous overlapping approvals across listings commit only one and preserve read timestamps', async () => {
            const owner = await makeUser('Overlap audit tutor');
            const l = await listing('Parallel approval A', [750], owner);
            const r = await listing('Parallel approval B', [760], owner);
            const left = await success(create(l), 201), right = await success(create(r), 201);
            const results = await Promise.all([tutorChange(left, 'Accepted', owner), tutorChange(right, 'Accepted', owner)]);
            assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
            const notices = (await notes(left)).concat(await notes(right)).filter(row => row.type === eventTypes.ACCEPTED);
            assert.equal(notices.length, 1);
            const note = notices[0], route = '/notifications/' + note._id + '/read';
            const first = await call('PATCH', route, student);
            const repeated = await call('PATCH', route, student);
            assert.equal(first.status, 200);
            assert.deepEqual(first.body, repeated.body);
            const persisted = await Notification.findById(note._id).lean();
            assert.equal(persisted.createdAt.getTime(), note.createdAt.getTime());
            assert.equal(persisted.readAt.toISOString(), first.body.notification.readAt);
            assert.ok((await call('PATCH', '/notifications/read-all', student)).body.updatedCount > 0);
            assert.equal((await call('GET', '/notifications/unread-count', student)).body.unreadCount, 0);
        });
        console.log(JSON.stringify({passed,failed}));
        if(failed)process.exitCode=1;
    }finally{
        // Close HTTP connections before disconnecting the models and cleaning up test collections.
        if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
        await mongoose.disconnect();
        try{
            // Check the name, marker and collection list before removing anything from this test run.
            if(owned){
                assert.equal(db.databaseName,name);
                assert.notEqual(db.databaseName,client.db().databaseName);
                assert.ok(await marker.findOne({_id:tag}));
                const allowed=['phase8_marker','users','tutoringlistings','sessionrequests','tutorbookingguards','notifications','reviews','conversations','messages','payments'];
                const collections=await db.listCollections({},{nameOnly:true}).toArray();
                assert.ok(collections.every(c=>allowed.includes(c.name)));
                for(const c of collections.filter(c=>c.name!=='phase8_marker'))await db.collection(c.name).drop();
                await marker.drop();
                assert.equal((await db.listCollections({},{nameOnly:true}).toArray()).length,0);
                console.log('Verified isolated HTTP database cleanup: zero collections remain.');
            }
        }finally{await client.close();}
    }
}
const originalError = console.error;
console.error=()=>{}; // Prevent existing controller diagnostics from printing connection details.
main().finally(() => { console.error = originalError; }).catch(error=>{console.log('Live HTTP test stopped:',safe(error));process.exitCode=1;});
