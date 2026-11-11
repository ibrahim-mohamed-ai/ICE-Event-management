import {apiUrl} from "@/lib/api-url";
export async function apiFetch<T>(path:string,init:RequestInit={}):Promise<T>{
 const headers=new Headers(init.headers);if(init.body&&!headers.has("Content-Type"))headers.set("Content-Type","application/json");headers.set("Accept","application/json");
 const response=await fetch(apiUrl(path),{...init,headers,credentials:"include",cache:"no-store"});
 const raw=await response.text();let payload:any=null;if(raw){try{payload=JSON.parse(raw);}catch{payload=raw;}}
 if(!response.ok){const message=typeof payload?.message==="string"?payload.message:Array.isArray(payload?.message)?payload.message.join(", "):"حدث خطأ أثناء الاتصال بالخادم.";const error=new Error(message) as Error&{status?:number};error.status=response.status;throw error;}
 return payload as T;
}
