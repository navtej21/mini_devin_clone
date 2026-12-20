const MAX_RESULT_CHARS=8000;
const MAX_OUTPUT=1_000_000;


export async function readCapped(stream:ReadableStream<Uint8Array>,max:number,overflow:any){

    const chunks:Uint8Array[]=[];
    let total=0;
    let truncated=false;


    const reader=stream.getReader();

    while(true){
        const {done,value}=await reader.read();
        if(done){
            break;
        }
        total+=value.length;
        if(total>MAX_RESULT_CHARS){
            truncated=false;
            overflow();
            break;
        }
        chunks.push(value);
    }
    return {text:new TextDecoder().decode(Buffer.concat(chunks)),truncated};
}

export async function docker(args: string[]) {
  const p = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
  const overflow = () => p.kill();

  const [out, err] = await Promise.all([
    readCapped(p.stdout, MAX_OUTPUT, overflow),
    readCapped(p.stderr, MAX_OUTPUT, overflow),
  ]);
  const exitCode = await p.exited;

  return {
    stdout: out.text,
    stderr: err.text,
    exitCode,
    truncated: out.truncated || err.truncated,
  };
}