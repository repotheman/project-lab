import { z } from 'zod';
import { AccessError, type Session } from '@/lib/api/session';

export type Scope = Session['scopes'][number];
export const contact = z.object({
  phone: z.string().trim().min(1).max(40), address: z.string().trim().min(1).max(320),
  email: z.union([z.email(),z.literal('')]).nullish(),
});
export const numbering = z.object({
  kind: z.string().regex(/^[A-Z_]{2,32}$/), prefix: z.string().regex(/^[A-Z0-9-]{1,16}$/),
  period: z.enum(['CONTINUOUS','YEARLY','MONTHLY']),
});
export const settings = z.object({
  name: z.string().trim().min(1).max(120), timezone: z.string().trim().min(1),
  contact, numbering: z.array(numbering).max(32),
  registration: z.string().max(120).optional(), accreditation: z.string().max(120).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(), mobileRequired: z.boolean().optional(),
  code: z.string().regex(/^[A-Z0-9_-]{1,24}$/).optional(),
});
const row = z.object({
  id: z.uuid(), version: z.number(), name: z.string().optional(), displayName: z.string().optional(),
  active: z.boolean().optional(), login: z.string().optional(), code: z.string().nullish(),
  roleIds: z.array(z.uuid()).optional(), permissionCodes: z.array(z.string()).optional(),
  contact: contact.nullish(), timezone: z.string().nullish(), currency: z.string().nullish(),
  registration: z.string().nullish(), accreditation: z.string().nullish(), logoId: z.uuid().nullish(),
  mobileRequired: z.boolean().nullish(), numbering: z.array(numbering).optional(),
});
export type Row = z.infer<typeof row>;
export type Section = 'organization'|'branches'|'employees'|'roles';
export type Write = { path:string; method:'POST'|'PUT'|'PATCH'; body:object; key?:string };
export type Save = (input:Write)=>Promise<void>;

async function checked(response:Response) {
  if (!response.ok) throw new AccessError(response.status);
  return response;
}

export async function read(path:string, revision:string, signal:AbortSignal) {
  return checked(await fetch('/api/v1/'+path, { cache:'no-store', signal, redirect:'error',
    headers:{'X-Context-Revision':revision} }));
}

export async function list(section:Section, revision:string, page:number, signal:AbortSignal) {
  if (section==='organization') {
    const data = row.parse(await (await read(section,revision,signal)).json());
    return {items:[data], total:1};
  }
  return z.object({items:z.array(row),total:z.number()}).parse(
    await (await read(section+'?size=20&page='+page,revision,signal)).json());
}

export async function choices(type:'roles'|'permissions', revision:string, signal:AbortSignal) {
  const result:{id:string;label:string;codes:string[]}[]=[];
  for(let page=0;;page++) {
    const raw=await (await read(type+'?size=100&page='+page,revision,signal)).json();
    const data=z.object({items:z.array(z.object({id:z.uuid().optional(),name:z.string().optional(),
      code:z.string().optional(),permissionCodes:z.array(z.string()).optional()})),total:z.number()}).parse(raw);
    for(const item of data.items) result.push({id:item.id??item.code!,label:item.name??item.code!,codes:item.permissionCodes??[]});
    if (!data.items.length || result.length>=data.total) return result;
  }
}

export async function write(input:Write,revision:string) {
  const csrf = z.object({token:z.string()}).parse(await (await read('auth/csrf',revision,AbortSignal.timeout(12000))).json());
  const form = input.body instanceof FormData ? input.body : null;
  const response=await checked(await fetch('/api/v1/'+input.path,{
    method:input.method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
    headers:{'X-Context-Revision':revision,'X-CSRF-TOKEN':csrf.token,'Idempotency-Key':input.key??crypto.randomUUID(),
      ...(form?{}:{'Content-Type':'application/json'})},
    body:form??JSON.stringify(input.body),
  }));
  return z.object({id:z.uuid()}).parse(await response.json());
}

export function message(error:unknown) {
  if(error instanceof AccessError) {
    switch(error.status) {
      case 403:return 'Access denied. Check your grants, identity proof and recent sign-in. Lock and unlock to verify again.';
      case 409:return 'Conflict. Check for duplicate values or a newer version. Reload before editing again.';
      case 413:case 415:return 'Choose a PNG under 512 KiB, up to 2048 pixels per side and 1 megapixel.';
      case 400:case 422:return 'Check the required fields, time zone, currency and numbering rules.';
      case 404:return 'The record is unavailable in this branch.';
    }
  }
  return 'Unable to confirm the result. Check your connection and retry the same request.';
}
