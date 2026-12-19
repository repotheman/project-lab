import { useFieldArray } from 'react-hook-form';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSchemaForm } from '@/hooks/use-schema-form';
import { Button } from '@/components/ui/button';
import { read, write, settings, message, type Row, type Save } from './api';

function Logo({ revision, current, choose }: {
  revision:string; current?:string|null; choose:(id:string)=>void;
}) {
  const [url,setUrl]=useState('');
  const preview=useQuery({queryKey:['logo',revision,current],enabled:!!current,gcTime:0,
    queryFn:async({signal})=>(await read('files/'+current,revision,signal)).blob()});
  useEffect(()=>{
    if(!preview.data) return;
    const src=URL.createObjectURL(preview.data);
    setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[preview.data]);
  const upload=useMutation({mutationFn:async(file:File)=>{
    const body=new FormData();
    body.set('file',file);body.set('scope','ORGANIZATION');body.set('purpose','LOGO');
    return write({path:'files',method:'POST',body},revision);
  },onSuccess:result=>choose(result.id)});
  return <section className="col-span-full rounded-lg border border-border p-4">
    <label>Laboratory logo · PNG, up to 512 KiB
      <input type="file" accept="image/png" disabled={upload.isPending}
        onChange={e=>{const file=e.target.files?.[0];if(file)upload.mutate(file);}}/>
    </label>
    {upload.isPending && <p role="status">Validating logo…</p>}
    {upload.isSuccess && <p role="status">Uploaded. Save the profile to apply this logo.</p>}
    {(upload.error||preview.error) && <p role="alert">{message(upload.error??preview.error)}</p>}
    {current && url && <img className="mt-3 max-h-24" src={url} alt="Laboratory logo preview"/>}
  </section>;
}

export function Settings({ row, branch, save, manager, revision, branding }: {
  row?:Row; branch:boolean; save:Save; manager:string; revision:string; branding:boolean;
}) {
  const [logo,setLogo]=useState(row?.logoId);
  const {register,handleSubmit,control,formState:{errors}}=useSchemaForm(settings,{numbering:row?.numbering??[]});
  const {fields,append,remove}=useFieldArray({control,name:'numbering'});
  return <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit(async data=>{
    if(branch) await save(row?{path:'branches/'+row.id,method:'PATCH',body:{...data,expectedVersion:row.version}}
      :{path:'branches',method:'POST',body:{...data,managerId:manager,active:true}});
    else await save({path:'organization',method:'PATCH',body:{...data,logoId:logo,expectedVersion:row!.version}});
  })}>
    <label>{branch?'Branch name':'Laboratory name'}<input required defaultValue={row?.name} {...register('name')}/></label>
    {branch?<label>Branch code<input required pattern="[A-Z0-9_\-]+" defaultValue={row?.code??''} {...register('code')}/></label>:
      <label>Currency · ISO code<input required maxLength={3} placeholder="INR" defaultValue={row?.currency??''} {...register('currency')}/></label>}
    <label>Time zone<input required placeholder="Asia/Kolkata" defaultValue={row?.timezone??''} {...register('timezone')}/></label>
    <label>Phone<input required defaultValue={row?.contact?.phone} {...register('contact.phone')}/></label>
    <label>Address<input required defaultValue={row?.contact?.address} {...register('contact.address')}/></label>
    <label>Email<input type="email" defaultValue={row?.contact?.email??''} {...register('contact.email')}/></label>
    {!branch && <>
      <label>Registration<input defaultValue={row?.registration??''} {...register('registration')}/></label>
      <label>Accreditation<input defaultValue={row?.accreditation??''} {...register('accreditation')}/></label>
      <label className="col-span-full"><input type="checkbox" defaultChecked={!!row?.mobileRequired} {...register('mobileRequired')}/> Require patient mobile number</label>
      {branding && <Logo revision={revision} current={logo} choose={setLogo}/>}
    </>}
    <fieldset className="col-span-full grid gap-3">
      <legend className="font-semibold">Numbering rules</legend>
      {fields.map((f,i)=><div key={f.id} className="grid grid-cols-4 items-end gap-2">
        <label>Series<input placeholder="VISIT" required {...register(`numbering.${i}.kind`)}/></label>
        <label>Prefix<input required {...register(`numbering.${i}.prefix`)}/></label>
        <label>Period<select {...register(`numbering.${i}.period`)}>
          {['CONTINUOUS','YEARLY','MONTHLY'].map(v=><option key={v}>{v}</option>)}</select></label>
        <button type="button" onClick={()=>remove(i)}>Remove</button>
      </div>)}
      <button className="justify-self-start" type="button" onClick={()=>append({kind:'',prefix:'',period:'CONTINUOUS'})}>+ Add series</button>
    </fieldset>
    {branch && !row && <p className="col-span-full">You will administer the new branch. Sign in again to refresh available locations.</p>}
    {Object.keys(errors).length>0 && <p className="col-span-full" role="alert">Check {Object.keys(errors).join(', ')}. Use uppercase codes and a valid contact.</p>}
    <Button type="submit">Save {branch?'branch':'profile'}</Button>
  </form>;
}
