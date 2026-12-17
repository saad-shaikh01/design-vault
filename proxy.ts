import {NextResponse,type NextRequest} from "next/server"
import {createHash,timingSafeEqual} from "node:crypto"
export function operator(req:Request){
 const password=process.env.STUDIO_PASSWORD
 if(!password||password.length<16)return false
 const digest=(s:string)=>createHash("sha256").update(s).digest()
 return timingSafeEqual(digest(req.headers.get("authorization")||""),digest("Basic "+Buffer.from("owner:"+password).toString("base64")))
}
export function proxy(req:NextRequest){
 const path=req.nextUrl.pathname
 if(/^\/p\/[a-f0-9]{48}(\/[a-z0-9-]+)?$/.test(path))return NextResponse.next()
 if(!process.env.STUDIO_PASSWORD && !path.startsWith("/api/studio") && !path.startsWith("/studio"))return NextResponse.next()
 if(!process.env.STUDIO_PASSWORD || process.env.STUDIO_PASSWORD.length<16)return new NextResponse("Set STUDIO_PASSWORD (16+ characters) in .env.local and restart. Sign in as owner.",{status:503})
 if(!operator(req))return new NextResponse("Sign in as owner",{status:401,headers:{"WWW-Authenticate":'Basic realm="DesignVault", charset="UTF-8"'}})
 const res=NextResponse.next()
 res.headers.set("Cache-Control","private, no-store")
 res.headers.set("X-Frame-Options","SAMEORIGIN")
 return res
}
