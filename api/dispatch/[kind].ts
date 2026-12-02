import type { VercelRequest, VercelResponse } from '@vercel/node';
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret=process.env.CRON_SECRET; const supplied=req.headers.authorization?.replace(/^Bearer\s+/i,'')||'';
  if(!secret || supplied!==secret) return res.status(401).json({error:'Unauthorized'});
  const kind=req.query.kind==='weekly'?'weekly':req.query.kind==='daily'?'daily':null; if(!kind) return res.status(400).json({error:'Invalid kind'});
  const token=process.env.GITHUB_TOKEN, owner=process.env.GITHUB_OWNER, repo=process.env.GITHUB_REPO; if(!token||!owner||!repo) return res.status(500).json({error:'GitHub configuration is incomplete'});
  const workflow=process.env.GITHUB_WORKFLOW_FILE||'briefing.yml'; const r=await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`,{method:'POST',headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','content-type':'application/json'},body:JSON.stringify({ref:process.env.GITHUB_BRANCH||'main',inputs:{kind}})});
  if(!r.ok) return res.status(502).json({error:`GitHub dispatch failed: ${r.status}`,detail:await r.text()}); return res.status(202).json({accepted:true,kind,workflow});
}
