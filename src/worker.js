// Gacha Collection — OAuth, EventSub et renouvellement des jetons
const SCOPES = 'channel:read:redemptions user:read:chat user:bot channel:bot';

const enc = new TextEncoder();

function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}})}

function b64(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}

function unb64(s){const v=s.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(v+'='.repeat((4-v.length%4)%4)),c=>c.charCodeAt(0))}

async function key(env){const raw=Uint8Array.from(atob(env.TOKEN_ENCRYPTION_KEY),c=>c.charCodeAt(0));if(raw.length!==32)throw Error('TOKEN_ENCRYPTION_KEY doit être une clé base64 de 32 octets');return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])}

async function encrypt(value,env){const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(env),enc.encode(value));return `${b64(iv)}.${b64(new Uint8Array(ciphertext))}`}

function cookie(request,name){const match=(request.headers.get('cookie')||'').match(new RegExp('(?:^|; )'+name+'=([^;]*)'));return match?decodeURIComponent(match[1]):null}

function redirect(url,headers={}){return new Response(null,{status:302,headers:{location:url,'cache-control':'no-store',...headers}})}



// Dechiffrement des jetons stockes dans D1 (aucune cle publique).
async function decrypt(value, env) {

  const [ivText, cipherText] = value.split('.');

  if (!ivText || !cipherText) throw new Error('Jeton chiffre invalide');

  const clear = await crypto.subtle.decrypt({name:'AES-GCM', iv:unb64(ivText)}, await key(env), unb64(cipherText));

  return new TextDecoder().decode(clear);

}

async function appAccessToken(env) {

  const body = new URLSearchParams({client_id:env.TWITCH_CLIENT_ID,client_secret:env.TWITCH_CLIENT_SECRET,grant_type:'client_credentials'});

  const response = await fetch('https://id.twitch.tv/oauth2/token', {method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body});

  if (!response.ok) throw new Error('Twitch: impossible de demander le jeton application ('+response.status+')');

  const data = await response.json();

  return data.access_token;

}

async function createRedemptionSubscription(env, broadcasterId, origin) {

  if (!env.TWITCH_EVENTSUB_SECRET) throw new Error('TWITCH_EVENTSUB_SECRET manquant');

  const appToken = await appAccessToken(env);

  const response = await fetch('https://api.twitch.tv/helix/eventsub/subscriptions', {

    method:'POST',

    headers:{'client-id':env.TWITCH_CLIENT_ID,'authorization':'Bearer '+appToken,'content-type':'application/json'},

    body:JSON.stringify({type:'channel.channel_points_custom_reward_redemption.add',version:'1',

      condition:{broadcaster_user_id:broadcasterId},

      transport:{method:'webhook',callback:origin+'/eventsub',secret:env.TWITCH_EVENTSUB_SECRET}})

  });

  const result = await response.json().catch(()=>({}));

  if (!response.ok) {

    // Twitch peut retourner 409 si cet abonnement existe deja.
    if (response.status===409) return 'Abonnement deja existant (409)';

    console.error('Creation EventSub refusee',response.status,JSON.stringify(result));

    throw new Error('Twitch refuse abonnement EventSub (HTTP '+response.status+')');

  }

  return 'Abonnement demande : '+(result.data?.[0]?.status || 'en verification');

}

async function createChatSubscription(env, broadcasterId, origin) {

  const appToken = await appAccessToken(env);



  const response = await fetch(

    "https://api.twitch.tv/helix/eventsub/subscriptions",

    {

      method: "POST",

      headers: {

        "Client-Id": env.TWITCH_CLIENT_ID,

        "Authorization": "Bearer " + appToken,

        "Content-Type": "application/json"

      },

      body: JSON.stringify({

        type: "channel.chat.message",

        version: "1",

        condition: {

          broadcaster_user_id: broadcasterId,

          user_id: broadcasterId

        },

        transport: {

          method: "webhook",

          callback: origin + "/eventsub",

          secret: env.TWITCH_EVENTSUB_SECRET

        }

      })

    }

  );



  const result = await response.json();



  if (!response.ok) {

    if (response.status === 409) {

      return "Abonnement chat déjà existant";

    }



    console.error("Erreur abonnement chat Twitch :", response.status, JSON.stringify(result));

    throw new Error(

      "Abonnement chat refusé : " + response.status

    );

  }



  return "Abonnement chat : " +

    (result.data?.[0]?.status || "en vérification");

}

async function refreshSavedToken(env, record) {

  const refreshToken = await decrypt(record.refresh_token,env);

  const body = new URLSearchParams({client_id:env.TWITCH_CLIENT_ID,client_secret:env.TWITCH_CLIENT_SECRET,grant_type:'refresh_token',refresh_token:refreshToken});

  const response = await fetch('https://id.twitch.tv/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body});

  if (!response.ok) throw new Error('Renouvellement Twitch refuse (HTTP '+response.status+')');

  const tokens = await response.json();

  await env.DB.prepare(`UPDATE twitch_auth SET access_token=?,refresh_token=?,expires_at=? WHERE twitch_user_id=?`)

    .bind(await encrypt(tokens.access_token,env),await encrypt(tokens.refresh_token||refreshToken,env),

      Math.floor(Date.now()/1000)+tokens.expires_in,record.twitch_user_id).run();

}

async function refreshExpiringTokens(env) {

  if (!env.DB || !env.TOKEN_ENCRYPTION_KEY || !env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) throw new Error('Configuration de renouvellement incomplete');

  const cutoff = Math.floor(Date.now()/1000)+3600;

  const {results=[]} = await env.DB.prepare('SELECT twitch_user_id,refresh_token FROM twitch_auth WHERE expires_at < ?').bind(cutoff).all();

  for (const record of results) await refreshSavedToken(env,record);

  console.log('Renouvellement Twitch termine, comptes traites :',results.length);

}



// Tirage fiable : seul le Worker choisit les lots après confirmation Twitch.
// Pour respecter les pourcentages personnalisés, configurer GACHA_WEIGHTS dans Cloudflare
// avec un tableau JSON de dix nombres, ex. [10,10,10,10,10,10,10,10,10,10].
function choosePrize(env) {

  let weights = Array(10).fill(10);

  if (env.GACHA_WEIGHTS) {

    try {

      const parsed = JSON.parse(env.GACHA_WEIGHTS);

      if (Array.isArray(parsed) && parsed.length === 10 && parsed.every(x => Number.isFinite(x) && x >= 0) && parsed.some(x => x > 0)) weights = parsed;

      else throw Error('GACHA_WEIGHTS doit contenir 10 nombres positifs ou nuls, avec au moins un > 0');

    } catch(e) { console.error('GACHA_WEIGHTS invalide',e); throw Error('Configuration des probabilites invalide'); }

  }

  const total = weights.reduce((a,b)=>a+b,0);

  const random = new Uint32Array(1); crypto.getRandomValues(random);

  let ticket = random[0] / 4294967296 * total;

  for (let i=0;i<10;i++) { ticket -= weights[i]; if(ticket < 0) return i+1; }

  return 10;

}

async function savePrize(env, e) {

  // Ne fait jamais confiance à un résultat transmis par le navigateur.
  const prize = choosePrize(env);

  // D1 batch est transactionnel ; changes() évite le double comptage lors des répétitions EventSub.
  await env.DB.batch([

    env.DB.prepare(`INSERT OR IGNORE INTO gacha_redemptions

      (redemption_id,twitch_user_id,twitch_username,reward_id,status)

      VALUES (?,?,?,?,'pending')`).bind(e.id,e.user_id,e.user_login,e.reward.id),

    env.DB.prepare(`UPDATE gacha_redemptions SET prize_id=?,status='completed',completed_at=CURRENT_TIMESTAMP

      WHERE redemption_id=? AND twitch_user_id=? AND status='pending'`)

      .bind(prize,e.id,e.user_id),

    env.DB.prepare(`INSERT INTO collections(twitch_user_id,twitch_username,reward_id,quantity)

      SELECT ?,?,?,1 WHERE changes()=1

      ON CONFLICT(twitch_user_id,reward_id) DO UPDATE SET

      quantity=quantity+1,twitch_username=excluded.twitch_username`)

      .bind(e.user_id,e.user_login,prize)

  ]);

}





function corsHeaders() {

  return {

    'access-control-allow-origin': '*',

    'access-control-allow-methods': 'GET, OPTIONS',

    'access-control-allow-headers': 'Content-Type',

    'cache-control': 'no-store'

  };

}



async function resultLookup(url,env) {

  const username=(url.searchParams.get('user')||'').trim().toLowerCase();

  const redemptionId=(url.searchParams.get('redemption_id')||'').trim();

  const since=Math.max(0,Math.floor(Number(url.searchParams.get('since'))||0));

  if(!/^[a-z0-9_]{3,25}$/.test(username)) return json({error:'Utilisateur invalide'},400);

  // Un identifiant StreamElements peut différer de l'identifiant Twitch ; recherche par utilisateur
  // et fenêtre temporelle en secours. Lecture seule : aucun gain ne peut être créé ici.
  let row=null;

  if(redemptionId && redemptionId.length<150) {

    row=await env.DB.prepare(`SELECT redemption_id,prize_id,twitch_username FROM gacha_redemptions

      WHERE redemption_id=? AND lower(twitch_username)=? AND status='completed'`)

      .bind(redemptionId,username).first();

  }

  if(!row) row=await env.DB.prepare(`SELECT redemption_id,prize_id,twitch_username FROM gacha_redemptions

      WHERE lower(twitch_username)=? AND status='completed'

      AND unixepoch(created_at)>=? ORDER BY created_at DESC, rowid DESC LIMIT 1`)

      .bind(username,since).first();

  return new Response(JSON.stringify({result:row||null}),{headers:{'content-type':'application/json; charset=utf-8',...corsHeaders()}});

}



// EventSub Twitch : signature HMAC, horodatage et stockage idempotent.
async function verifyEventSub(request, raw, secret) {

  const id = request.headers.get('Twitch-Eventsub-Message-Id');

  const timestamp = request.headers.get('Twitch-Eventsub-Message-Timestamp');

  const signature = request.headers.get('Twitch-Eventsub-Message-Signature');

  if (!secret || !id || !timestamp || !signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;

  const sentAt = Date.parse(timestamp);

  if (!Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > 10 * 60 * 1000) return false;

  const key = await crypto.subtle.importKey('raw', enc.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['verify']);

  const expected = Uint8Array.from(signature.slice(7).match(/.{2}/g), hex => parseInt(hex, 16));

  return crypto.subtle.verify('HMAC', key, expected, enc.encode(id + timestamp + raw));

}



async function getNextAlbumRequest(env) {

  const now = Math.floor(Date.now() / 1000);



  // Terminer les albums affichés depuis au moins 15 secondes.
  await env.DB.prepare(`

    UPDATE album_requests

    SET status = 'completed', completed_at = ?

    WHERE status = 'processing'

      AND started_at <= ?

  `).bind(now, now - 15).run();



  // Réserver la prochaine demande uniquement si aucun album
  // n'est déjà en cours d'affichage.
  await env.DB.prepare(`

    UPDATE album_requests

    SET status = 'processing', started_at = ?

    WHERE id = (

      SELECT id FROM album_requests

      WHERE status = 'pending'

      ORDER BY id ASC

      LIMIT 1

    )

    AND NOT EXISTS (

      SELECT 1 FROM album_requests

      WHERE status = 'processing'

    )

  `).bind(now).run();



  const active = await env.DB.prepare(`

    SELECT id, twitch_user_id, twitch_username, started_at

    FROM album_requests

    WHERE status = 'processing'

    ORDER BY id ASC

    LIMIT 1

  `).first();



  if (!active) {

    return new Response(JSON.stringify({ status: 'empty' }), {

      headers: {

        'content-type': 'application/json; charset=utf-8',

        ...corsHeaders()

      }

    });

  }



  const rewards = await env.DB.prepare(`

    SELECT reward_id, quantity

    FROM collections

    WHERE twitch_user_id = ?

  `).bind(active.twitch_user_id).all();



  return new Response(JSON.stringify({

    status: 'active',

    username: active.twitch_username,

    started_at: active.started_at,

    duration: 15,

    rewards: rewards.results || []

  }), {

    headers: {

      'content-type': 'application/json; charset=utf-8',

      ...corsHeaders()

    }

  });

}



async function eventsub(request, env) {

  if (!env.DB || !env.TWITCH_EVENTSUB_SECRET) return json({error:'Configuration EventSub incomplète'},500);

  const raw = await request.text();

  if (!(await verifyEventSub(request, raw, env.TWITCH_EVENTSUB_SECRET))) return json({error:'Signature EventSub invalide'},403);

  let payload;

  try { payload = JSON.parse(raw); } catch { return json({error:'JSON invalide'},400); }

  const type = request.headers.get('Twitch-Eventsub-Message-Type');

  if (type === 'webhook_callback_verification') {

    if (typeof payload.challenge !== 'string') return json({error:'Challenge absent'},400);

    return new Response(payload.challenge,{headers:{'content-type':'text/plain; charset=utf-8'}});

  }

  if (type === 'revocation') {

    console.warn('Abonnement Twitch EventSub révoqué', payload.subscription?.type);

    return new Response(null,{status:204});

  }

  if (type !== 'notification') return json({error:'Type de message inconnu'},400);

  if (payload.subscription?.type === 'channel.channel_points_custom_reward_redemption.add') {

    const e = payload.event;

    if (e?.reward?.title === (env.GACHA_REWARD_TITLE || 'Machine Gacha') && e.id && e.user_id && e.user_login && e.reward.id) {

      await savePrize(env,e);

    }

  }

  if (payload.subscription?.type === 'channel.chat.message') {

  const message = payload.event;



  if (message?.message?.text?.trim().toLowerCase() === '!collection') {

  const userId = message.chatter_user_id;

  const username = message.chatter_user_login;

  const messageId = message.message_id;



  if (userId && username && messageId) {

    const now = Math.floor(Date.now() / 1000);



    // Vérifier si ce message Twitch a déjà été traité
    const existing = await env.DB.prepare(

      'SELECT id FROM album_requests WHERE message_id = ?'

    ).bind(messageId).first();



    if (!existing) {

      // Vérifier le cooldown individuel de 5 minutes
      const cooldown = await env.DB.prepare(

        'SELECT last_request_at FROM album_cooldowns WHERE twitch_user_id = ?'

      ).bind(userId).first();



      if (!cooldown || now - cooldown.last_request_at >= 30) {

        await env.DB.batch([

          env.DB.prepare(

            `INSERT INTO album_requests

             (message_id, twitch_user_id, twitch_username)

             VALUES (?, ?, ?)`

          ).bind(messageId, userId, username),



          env.DB.prepare(

            `INSERT INTO album_cooldowns

             (twitch_user_id, last_request_at)

             VALUES (?, ?)

             ON CONFLICT(twitch_user_id)

             DO UPDATE SET last_request_at = excluded.last_request_at`

          ).bind(userId, now)

        ]);



        console.log('Album ajouté à la file :', username);

      } else {

        console.log('Cooldown !collection actif :', username);

      }

    }

  }

}

}

  return new Response(null,{status:204});

}




// ==========================================================
// Administration des collections - accès protégé par secret
// ==========================================================
function adminHtml() {
  const page = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Administration Gacha Collection</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101b3c;color:#fff;font-family:Arial,sans-serif;padding:20px}
main{width:100%;max-width:470px;background:#23396c;padding:30px;border-radius:20px;text-align:center}
h1{font-size:25px}p{line-height:1.5;color:#d5e8ff}label{display:block;text-align:left;margin-top:15px;font-weight:bold}
input{width:100%;margin-top:7px;padding:13px;border:1px solid #9ebaf0;border-radius:10px;font-size:16px}
button{width:100%;margin-top:20px;padding:15px;border:0;border-radius:10px;background:#d84d61;color:white;font-weight:bold;font-size:16px;cursor:pointer}
button:disabled{opacity:.5;cursor:not-allowed}#result{margin-top:20px;white-space:pre-wrap;overflow-wrap:anywhere}
</style></head><body><main>
<h1>❄️ Administration Gacha ❄️</h1>
<p>Réinitialiser toutes les collections actives des spectateurs.</p>
<p>⚠️ Cette opération est réelle et irréversible depuis cette page. Les cooldowns, l'historique Gacha et les connexions Twitch seront conservés.</p>
<label for="key">Clé administrateur</label><input id="key" type="password" autocomplete="off" spellcheck="false" placeholder="ALBUM_API_KEY">
<label for="confirmation">Écris exactement REINITIALISER</label><input id="confirmation" type="text" autocomplete="off" spellcheck="false" placeholder="REINITIALISER">
<button id="reset" type="button">🗑️ Réinitialiser toutes les collections</button>
<p id="result" role="status" aria-live="polite"></p>
</main><script>
const btn=document.getElementById('reset');
btn.addEventListener('click',async()=>{
 const secret=document.getElementById('key').value;
 const typed=document.getElementById('confirmation').value;
 const output=document.getElementById('result');
 if(!secret){output.textContent='Entre ta clé administrateur.';return;}
 if(typed!=='REINITIALISER'){output.textContent='Écris exactement REINITIALISER pour confirmer.';return;}
 if(!confirm('ATTENTION : supprimer réellement toutes les collections actives ?'))return;
 if(!confirm('DERNIÈRE CONFIRMATION : cette opération remettra tous les albums à zéro. Continuer ?'))return;
 btn.disabled=true;output.textContent='Réinitialisation en cours...';
 try{
  const response=await fetch('/admin/reset',{
   method:'POST',headers:{'Content-Type':'application/json','X-Album-Key':secret},
   body:JSON.stringify({confirmation:'REINITIALISER'})
  });
  const data=await response.json();
  output.textContent=data.message||data.error||'Réponse inattendue.';
  if(response.ok){document.getElementById('confirmation').value='';document.getElementById('key').value='';}
 }catch(e){output.textContent='Erreur réseau. Vérifie le Worker avant de réessayer.';}
 finally{btn.disabled=false;}
});
</script></body></html>`;
  return new Response(page, {headers:{
    'content-type':'text/html; charset=utf-8',
    'cache-control':'no-store',
    'content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'x-content-type-options':'nosniff',
    'referrer-policy':'no-referrer'
  }});
}

async function adminKeyValid(provided, expected) {
  if(typeof provided!=='string'||!provided||typeof expected!=='string'||!expected)return false;
  const toHash=async x=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x)));
  const [a,b]=await Promise.all([toHash(provided),toHash(expected)]);
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
  return diff===0;
}

async function adminReset(request,env,url){
  if(!env.ALBUM_API_KEY||!env.DB)return json({error:'Configuration administrateur ou D1 manquante.'},503);
  // La page et l'API doivent être utilisées depuis la même origine.
  if(request.headers.get('origin')!==url.origin)return json({error:'Origine non autorisée.'},403);
  const ok=await adminKeyValid(request.headers.get('X-Album-Key'),env.ALBUM_API_KEY);
  if(!ok)return json({error:'Clé administrateur incorrecte.'},401);
  let payload;
  try{payload=await request.json();}catch{return json({error:'Corps JSON invalide.'},400);}
  if(payload?.confirmation!=='REINITIALISER')return json({error:'Confirmation incorrecte.'},400);
  // D1 batch : opérations exécutées ensemble, avec retour arrière en cas d'échec.
  // On ne touche ni à album_cooldowns, ni à gacha_redemptions, ni à twitch_auth.
  const result=await env.DB.batch([
    env.DB.prepare("UPDATE album_requests SET status='completed' WHERE status IN ('pending','processing')"),
    env.DB.prepare('DELETE FROM collections')
  ]);
  const deleted=result?.[1]?.meta?.changes;
  return json({success:true,message:'✅ Collections réinitialisées ! '+
    (Number.isInteger(deleted)?deleted+' ligne(s) supprimée(s). ':'')+
    'Cooldowns, historique Gacha et connexions Twitch conservés.'});
}

export default {

 async scheduled(event,env,ctx){ctx.waitUntil(refreshExpiringTokens(env));},

 async fetch(request,env){

 try{

 const url=new URL(request.url);const origin=url.origin;

 if(url.pathname==='/admin'&&request.method==='GET')return adminHtml();
 if(url.pathname==='/admin/reset'&&request.method==='POST')return adminReset(request,env,url);




if (request.method === 'OPTIONS' &&

    (url.pathname === '/album/current' ||

     url.pathname === '/gacha/result')) {

  return new Response(null, {

    status: 204,

    headers: corsHeaders()

  });

}



 if(url.pathname==='/eventsub' && request.method==='POST')return eventsub(request,env);

  if(url.pathname==='/gacha/result' && request.method==='GET')return resultLookup(url,env);



if (url.pathname === '/album/current' && request.method === 'GET') {

  return getNextAlbumRequest(env);

}



if (url.pathname === '/album/next' && request.method === 'GET') {

  const apiKey = request.headers.get('X-Album-Key');



  if (!env.ALBUM_API_KEY || apiKey !== env.ALBUM_API_KEY) {

    return json({ error: 'Accès non autorisé' }, 401);

  }



  return json({

  status: 'ready',

  message: 'Route administrative protégée'

});

} if(request.method!=='GET')return json({error:'Méthode non autorisée'},405);

 if(url.pathname==='/')return json({service:'Gacha Collection',status:'online',database:!!env.DB,oauth:'Prêt à autoriser /auth/start',eventsub:'Webhook prêt ; abonnement demandé lors de /auth/start'});

 if(url.pathname==='/auth/start'){
    if(!env.TWITCH_CHANNEL_LOGIN)return json({error:'TWITCH_CHANNEL_LOGIN manquant'},503);

   if(!env.TWITCH_CLIENT_ID||!env.TWITCH_CLIENT_SECRET||!env.TOKEN_ENCRYPTION_KEY||!env.DB)return json({error:'Configuration incomplète'},500);

   const state=b64(crypto.getRandomValues(new Uint8Array(32)));

   const authorize=new URL('https://id.twitch.tv/oauth2/authorize');

   authorize.searchParams.set('response_type','code');authorize.searchParams.set('client_id',env.TWITCH_CLIENT_ID);

   authorize.searchParams.set('redirect_uri',origin+'/auth/callback');authorize.searchParams.set('scope',SCOPES);authorize.searchParams.set('state',state);

   return redirect(authorize.toString(),{'set-cookie':`gacha_oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/auth; Max-Age=600`});

 }

 if(url.pathname==='/auth/callback'){

   const state=url.searchParams.get('state');const stored=cookie(request,'gacha_oauth_state');

   if(!state||!stored||state!==stored)return json({error:'État OAuth invalide ou expiré. Recommencez avec /auth/start.'},403);

   if(url.searchParams.has('error'))return json({error:'Autorisation refusée'},403);

   const code=url.searchParams.get('code');if(!code)return json({error:'Code OAuth manquant'},400);

   const body=new URLSearchParams({client_id:env.TWITCH_CLIENT_ID,client_secret:env.TWITCH_CLIENT_SECRET,code,grant_type:'authorization_code',redirect_uri:origin+'/auth/callback'});

   const tokenResponse=await fetch('https://id.twitch.tv/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body});

   if(!tokenResponse.ok)return json({error:'Échange OAuth refusé par Twitch'},502);

   const tokens=await tokenResponse.json();

   const userResponse=await fetch('https://api.twitch.tv/helix/users',{headers:{authorization:`Bearer ${tokens.access_token}`,'client-id':env.TWITCH_CLIENT_ID}});

   if(!userResponse.ok)return json({error:'Impossible de lire le compte Twitch'},502);

   const user=(await userResponse.json()).data?.[0];if(!user||user.login.toLowerCase()!==String(env.TWITCH_CHANNEL_LOGIN||'').trim().toLowerCase())return json({error:'Connectez-vous avec le compte Twitch configuré'},403);

   const access=await encrypt(tokens.access_token,env),refresh=await encrypt(tokens.refresh_token,env);

   await env.DB.prepare(`INSERT INTO twitch_auth (twitch_user_id,twitch_username,access_token,refresh_token,expires_at) VALUES (?,?,?,?,?) ON CONFLICT(twitch_user_id) DO UPDATE SET twitch_username=excluded.twitch_username,access_token=excluded.access_token,refresh_token=excluded.refresh_token,expires_at=excluded.expires_at`).bind(user.id,user.login,access,refresh,Math.floor(Date.now()/1000)+tokens.expires_in).run();

   let chatStatus = "non vérifié";

   let subscriptionStatus;

   try { subscriptionStatus = await createRedemptionSubscription(env,user.id,origin);



try {

  chatStatus = await createChatSubscription(env, user.id, origin);

} catch (chatError) {

  console.error("Abonnement chat Twitch :", chatError);

  chatStatus = "Échec : " + chatError.message;

};

    }

   catch (error) { console.error('EventSub',error); subscriptionStatus = 'Echec de creation EventSub : '+error.message; }

   return new Response(

  'Connexion Twitch réussie ! Autorisation enregistrée. ' +

  subscriptionStatus + '. Chat Twitch : ' + chatStatus + '.',

  {

    headers: {

      'content-type': 'text/plain; charset=utf-8',

      'cache-control': 'no-store',

      'set-cookie': 'gacha_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/auth; Max-Age=0'

    }

  }

);

 }

 return json({error:'Route introuvable'},404);

 }catch(error){console.error('Worker OAuth',error);return json({error:'Erreur serveur. Vérifiez les logs Cloudflare.'},500)}

}};


