import React, {useEffect, useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import {Api} from './api';
import {Job, JobResult, User, clock, mediaUrl} from './domain';
import {Page, Title, Heading, Body, Card, Button, ErrorText, Score} from './ui';
import {TeamNameInput} from './TeamPicker';
import {VideoCard} from './VideoCard';
type Clip = {id:string;name:string;upload_index:number;clock:number|null;clock_checked?:boolean;job_id?:string;status:string;excluded:boolean;error?:string;progress_percent?:number;stage?:string;team_candidates?:Job['team_candidates'];result?:JobResult & {events:{description?:string;event:string}[]}};
type Batch = {id:string;status:string;clips:Clip[];reel?:string;match_id?:number;error?:string};
export function BatchScreen({api,user,onClose,onSummary}:{api:Api;user:User;onClose:()=>void;onSummary:(id:number)=>void}) {
 const key=`footy.batch:${api.base}:${user.userId}`;
 const [id,setId]=useState<string|null>(null),[batch,setBatch]=useState<Batch|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [names,setNames]=useState<Record<string,Record<number,string>>>({});
 useEffect(()=>{AsyncStorage.getItem(key).then(v=>{setId(v);setReady(true)}).catch(e=>{setError(e.message);setReady(true)})},[key]);
 useEffect(()=>{if(!id)return;let alive=true;let timer:ReturnType<typeof setTimeout>;
 const poll=async()=>{try{const b=await api.request<Batch>(`/api/batches/${id}`);if(alive)setBatch(b);if(b.status==='processing'&&b.clips.some(c=>!c.excluded)&&b.clips.every(c=>c.excluded||(c.status==='completed'&&c.clock_checked))){await api.post(`/api/batches/${id}/finish`,{})}}catch(e){if(alive)setError((e as Error).message)}finally{if(alive)timer=setTimeout(poll,2500)}};poll();return()=>{alive=false;clearTimeout(timer)}},[id,api]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function upload(batchId:string,clipId:string,asset:DocumentPicker.DocumentPickerAsset){const job=await api.submitFile(asset,user.userId);await api.post(`/api/batches/${batchId}/clips/${clipId}/attach`,{job_id:job.job_id});}
 async function choose(){const picked=await DocumentPicker.getDocumentAsync({type:'video/*',multiple:true,copyToCacheDirectory:true});if(picked.canceled)return;if(picked.assets.length<2)throw new Error('Choose at least two clips here; use single-video upload for one clip.');
 const b=await api.post<Batch>('/api/batches',{user_id:user.userId,names:picked.assets.map(a=>a.name)});await AsyncStorage.setItem(key,b.id);setId(b.id);setBatch(b);
 for(let i=0;i<picked.assets.length;i++){try{await upload(b.id,b.clips[i].id,picked.assets[i])}catch(e){setError(`${picked.assets[i].name}: ${(e as Error).message}`)}}}
 return <Page><Title>Match clips</Title><ErrorText message={error}/>
 {!id&&ready&&<Button title="Select match videos" disabled={busy} onPress={()=>run(choose)}/>}
 {batch&&<><Heading>Chosen clip order</Heading><Body muted>Readable match clocks first. Clips without a readable clock follow in upload order. Order updates while clocks are read.</Body>
 {batch.clips.map((c,i)=><Card key={c.id}><Heading>{i+1}. {c.name}</Heading><Body>{c.clock===null?(c.clock_checked?'Clock unreadable — upload order':'Reading clock…'):clock(c.clock)}</Body><Body>{c.excluded?'Excluded':`${c.stage||c.status} · ${c.progress_percent||0}%`}</Body><ErrorText message={c.error||''}/>
 {!c.excluded&&c.status==='awaiting_team_confirmation'&&<>{(c.team_candidates||[]).map(candidate=><TeamNameInput key={candidate.cluster_id} candidate={candidate} base={api.base} name={names[c.id]?.[candidate.cluster_id]||''} onChange={name=>setNames(old=>({...old,[c.id]:{...old[c.id],[candidate.cluster_id]:name}}))}/>)}<Button title="Confirm teams" disabled={busy||!names[c.id]?.[1]?.trim()||!names[c.id]?.[2]?.trim()} onPress={()=>run(async()=>{await api.confirmNames(c.job_id!,names[c.id][1],names[c.id][2])})}/></>}
 {!c.excluded&&['pending','failed'].includes(c.status)&&<><Button title="Retry clip upload" disabled={busy} onPress={()=>run(async()=>{const picked=await DocumentPicker.getDocumentAsync({type:'video/*',copyToCacheDirectory:true});if(!picked.canceled)await upload(batch.id,c.id,picked.assets[0])})}/><Button secondary title="Exclude clip" disabled={busy} onPress={()=>run(async()=>{await api.post(`/api/batches/${batch.id}/clips/${c.id}/exclude`,{})})}/></>}
 {c.result&&!c.excluded&&<><Score scores={c.result.score_sheet}/>{c.result.events.map((e,j)=><Body key={j}>{e.description||e.event}</Body>)}{c.result.clips.map((h,j)=><VideoCard key={j} url={mediaUrl(api.base,h.url)!} title={h.event_types.join(' · ')} detail={`${clock(h.start_seconds)}–${clock(h.end_seconds)}`}/>)}</>}
 </Card>)}
 <ErrorText message={batch.error||''}/>
 {batch.status==='combining'&&<Body>Combining main highlight…</Body>}
 {batch.status!=='completed'&&batch.status!=='combining'&&<Button title="Create combined main highlight" disabled={busy||!batch.clips.some(c=>!c.excluded)||batch.clips.some(c=>!c.excluded&&(c.status!=='completed'||!c.clock_checked))} onPress={()=>run(async()=>{await api.post(`/api/batches/${batch.id}/finish`,{})})}/>}
 {batch.status==='completed'&&<>{batch.reel?<VideoCard url={mediaUrl(api.base,batch.reel)!} title="Combined main highlight"/>:<Body>No event highlights were detected.</Body>}<Button title="Open match summary" onPress={()=>onSummary(batch.match_id!)}/><Button secondary title="New match clips" onPress={()=>run(async()=>{await AsyncStorage.removeItem(key);setId(null);setBatch(null)})}/></>}
 </>}
 <Button secondary title="Back" onPress={onClose}/></Page>
}
