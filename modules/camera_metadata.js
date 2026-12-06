// Read JPEG EXIF 35mm-equivalent focal length. Other formats fall back.
export async function equivalentFocal(blob) {
    try {
        const v = new DataView(await blob.slice(0, 262144).arrayBuffer());
        if (v.getUint16(0) !== 0xffd8) return null;
        for (let p=2; p+4<v.byteLength;) {
            const marker=v.getUint16(p), length=v.getUint16(p+2);
            if (marker===0xffda || length<2) break;
            if (marker===0xffe1 && v.getUint32(p+4)===0x45786966 && v.getUint16(p+8)===0) {
                const t=p+10, le=v.getUint16(t)===0x4949;
                const u16=o=>v.getUint16(o,le), u32=o=>v.getUint32(o,le);
                if (u16(t+2)!==42) return null;
                const find=(offset,tag)=>{const q=t+offset; for(let i=0;i<u16(q);i++){const e=q+2+12*i;if(u16(e)===tag)return e;} return null;};
                const exif=find(u32(t+4),0x8769);
                if(exif!==null){const e=find(u32(exif+8),0xa405);if(e!==null && u16(e+2)===3 && u32(e+4)===1)return u16(e+8)||null;}
            }
            p+=2+length;
        }
    } catch (_) { /* Missing or malformed metadata. */ }
    return null;
}
