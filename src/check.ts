const keys=["GITHUB_API_KEY","CLAUDE_API_KEY"];

for(const k of keys){
    const chars=process.env[k];
    console.log(`length of the chars :${chars?chars.length : 'undefined'}`);
}
