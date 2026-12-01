(function(){
'use strict';
var settings={animationSeconds:2.7,autoTest:false,lot1:'Surprise !',lot2:'Bonus',lot3:'Cadeau',lot4:'Jackpot',lot5:'Mystère',lot6:'Récompense 6',lot7:'Récompense 7',lot8:'Récompense 8',lot9:'Récompense 9',lot10:'Récompense 10',percent1:10,percent2:10,percent3:10,percent4:10,percent5:10,percent6:10,percent7:10,percent8:10,percent9:10,percent10:10};
var ready=false,busy=false,stage=null,autoTimer=null,loadReceived=false;
var VISIBLE_REWARD_MS=5000;
var FADE_MS=700;

/* Bruitages originaux générés localement (aucun fichier MP3 à héberger).
   SFX_VOLUME : 0 = muet, 1 = volume maximum. */
var SFX_VOLUME=0.32;
/* Audio personnalisé depuis FIELDS > Personnalisation StreamElements. */
var customAudio=[];
function playHostedSound(fieldName, fallback){
  var url=String(settings[fieldName]||'').trim();
  if(!/^https:\/\//i.test(url)){fallback();return;}
  try{
    var sound=new Audio(url);
    sound.volume=Math.min(1,Math.max(0,Number(settings.soundVolume==null?32:settings.soundVolume)/100));
    customAudio.push(sound);
    if(fieldName==='ballsSound'){
      window.setTimeout(function(){
        try{sound.pause();sound.currentTime=0;}catch(err){}
        var i=customAudio.indexOf(sound);if(i!==-1)customAudio.splice(i,1);
      },1530);
    }
    sound.addEventListener('ended',function(){var i=customAudio.indexOf(sound);if(i!==-1)customAudio.splice(i,1);});
    sound.addEventListener('error',function(){var i=customAudio.indexOf(sound);if(i!==-1)customAudio.splice(i,1);});
    var attempt=sound.play();
    if(attempt&&attempt.catch)attempt.catch(function(){/* Lecture bloquée par le navigateur. */});
  }catch(err){fallback();}
}
var audioContext=null;
function getAudio(){
  try{
    var AudioClass=window.AudioContext||window.webkitAudioContext;
    if(!AudioClass)return null;
    if(!audioContext)audioContext=new AudioClass();
    if(audioContext.state==='suspended'){
      var promise=audioContext.resume();
      if(promise&&promise.catch)promise.catch(function(){});
    }
    return audioContext;
  }catch(err){return null;}
}
function noiseBurst(ctx,when,duration,volume,frequency){
  var count=Math.max(1,Math.ceil(ctx.sampleRate*duration));
  var buffer=ctx.createBuffer(1,count,ctx.sampleRate);
  var samples=buffer.getChannelData(0);
  for(var i=0;i<count;i++)samples[i]=(Math.random()*2-1);
  var source=ctx.createBufferSource();
  source.buffer=buffer;
  var filter=ctx.createBiquadFilter();
  filter.type='bandpass';filter.frequency.value=frequency;filter.Q.value=0.85;
  var gain=ctx.createGain();
  gain.gain.setValueAtTime(0.0001,when);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001,volume*SFX_VOLUME),when+0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001,when+duration);
  source.connect(filter);filter.connect(gain);gain.connect(ctx.destination);
  source.start(when);source.stop(when+duration+0.01);
}
function plasticTick(ctx,when,volume,pitch){
  noiseBurst(ctx,when,0.038,volume,pitch);
  var oscillator=ctx.createOscillator();
  var gain=ctx.createGain();
  oscillator.type='triangle';
  oscillator.frequency.setValueAtTime(pitch*0.62,when);
  oscillator.frequency.exponentialRampToValueAtTime(pitch*0.30,when+0.055);
  gain.gain.setValueAtTime(Math.max(0.0001,volume*SFX_VOLUME*0.28),when);
  gain.gain.exponentialRampToValueAtTime(0.0001,when+0.065);
  oscillator.connect(gain);gain.connect(ctx.destination);
  oscillator.start(when);oscillator.stop(when+0.07);
}
function playRattle(){
  var ctx=getAudio();if(!ctx||ctx.state!=='running')return;
  var now=ctx.currentTime+0.025;
  // Petits chocs irréguliers, arrêt avant la fin des 1,53 s de secousse.
  var offsets=[0,.10,.20,.30,.41,.51,.62,.72,.83,.94,1.04,1.15,1.26,1.36,1.44];
  offsets.forEach(function(t,i){
    plasticTick(ctx,now+t,0.26+(i%4)*0.055,850+(i*137)%1100);
    if(i%3===0)noiseBurst(ctx,now+t+0.027,0.045,0.10,1600);
  });
}
function playCapsulePop(){
  var ctx=getAudio();if(!ctx||ctx.state!=='running')return;
  var now=ctx.currentTime+0.025;
  // Ouverture kawaii : petit « plop » doux, puis deux notes scintillantes.
  noiseBurst(ctx,now,0.045,0.16,1450);
  function tone(start,frequency,length,volume,type){
    var oscillator=ctx.createOscillator();
    var gain=ctx.createGain();
    oscillator.type=type||'sine';
    oscillator.frequency.setValueAtTime(frequency,start);
    oscillator.frequency.exponentialRampToValueAtTime(frequency*1.08,start+length);
    gain.gain.setValueAtTime(0.0001,start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001,volume*SFX_VOLUME),start+0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001,start+length);
    oscillator.connect(gain);gain.connect(ctx.destination);
    oscillator.start(start);oscillator.stop(start+length+0.01);
  }
  tone(now,330,0.11,0.28,'sine');
  tone(now+0.07,784,0.24,0.24,'sine');
  tone(now+0.19,1175,0.32,0.19,'sine');
}
function hideGacha(){
  var root=el('machine-stage');
  if(root){
    root.style.transition='opacity '+FADE_MS+'ms ease, visibility 0s linear '+FADE_MS+'ms';
    root.style.opacity='0';
    root.style.visibility='hidden';
    root.style.pointerEvents='none';
  }
  var s=el('gacha-status');if(s)s.style.visibility='hidden';
}
function showGacha(){
  var root=el('machine-stage');
  if(root){
    root.style.transition='opacity '+FADE_MS+'ms ease, visibility 0s';
    root.style.visibility='visible';
    root.style.opacity='1';
    root.style.pointerEvents='none';
  }
  var s=el('gacha-status');if(s)s.style.visibility='hidden';
}
function el(id){return document.getElementById(id)}
function status(s){if(el('gacha-status'))el('gacha-status').textContent=s}
function reward(){var arr=[1,2,3,4,5,6,7,8,9,10].map(function(n){return {name:String(settings['lot'+n]||'Lot '+n),image:String(settings['image'+n]||''),w:Math.max(0,Number(settings['percent'+n])||0)}});var sum=arr.reduce(function(a,b){return a+b.w},0);if(sum<=0){arr[0].chance=100;return arr[0]}arr.forEach(function(p){p.chance=100*p.w/sum});var r=Math.random()*sum;for(var i=0;i<arr.length;i++){r-=arr[i].w;if(r<0)return arr[i]}return arr[arr.length-1]}
function setPrizeImage(url){var img=el('result-image');if(!img)return;img.classList.remove('has-image');img.removeAttribute('src');if(!url)return;var u=String(url).trim();if(!/^(https?:\/\/|data:image\/)/i.test(u))return;img.onload=function(){img.classList.add('has-image')};img.onerror=function(){img.classList.remove('has-image')};img.src=u}
function applyAssets(){
  var assets=[['machineImage',['machine-base']],['chuteImage',['chute']],['leverImage',['gacha-lever']]];
  assets.forEach(function(entry){
    var src=String(settings[entry[0]]||'').trim();
    entry[1].forEach(function(id){var img=el(id);if(img&&/^https?:\/\//i.test(src))img.src=src;});
  });
  var capsule=String(settings.capsuleImage||'').trim();
  if(/^https?:\/\//i.test(capsule)){
    document.querySelectorAll('[data-asset="capsuleImage"]').forEach(function(img){img.src=capsule});
  }
  var opening=String(settings.openingCapsuleImage||'').trim();
  var shellImage=/^https?:\/\//i.test(opening)?opening:(/^https?:\/\//i.test(capsule)?capsule:'');
  var left=el('shell-left-image'),right=el('shell-right-image');
  if(shellImage){if(left)left.src=shellImage;if(right)right.src=shellImage;}
}
function draw(name,prize){
  init();
  if(!ready){status('ERREUR : éléments introuvables');return}
  if(busy){status('Tirage déjà en cours');return}
  busy=true;showGacha();
  el('result-name').textContent=(name||'Viewer de test')+' a gagné :';
  el('result-prize').textContent=prize.name;
  setPrizeImage(prize.image);
  stage.classList.remove('playing','show-result','revealing');
  void stage.offsetWidth;
  stage.classList.add('playing');
  playHostedSound('ballsSound',playRattle);
  status('ANIMATION EN COURS…');
  window.setTimeout(function(){
    stage.classList.remove('playing');
    stage.classList.add('revealing');
    // Le son coïncide avec le début de l'ouverture des deux moitiés.
    playHostedSound('openingSound',playCapsulePop);
    status('GAGNÉ : '+prize.name);
    window.setTimeout(function(){
      stage.classList.remove('revealing');
      busy=false;hideGacha();
      status('PRÊT ✓ — attente points Twitch');
    },VISIBLE_REWARD_MS);
  },Math.round(Math.min(3,Math.max(2.6,Number(settings.animationSeconds)||2.7))*1000));
}
function applyRewardCardImage(){
  var card=el('reward-result');
  if(!card)return;
  var url=String(settings.rewardCardImage||'').trim();
  // Aucune image choisie : garder l'image jaune intégrée dans le CSS.
  if(!/^https?:\/\//i.test(url)){
    card.style.removeProperty('background-image');
    return;
  }
  // Utiliser directement l'URL validée (hébergement StreamElements).
  card.style.backgroundImage='url('+JSON.stringify(url)+')';
}
function applyRewardCardStyle(){
  var card=el('reward-result');
  if(!card)return;
  function safeColor(value,fallback){
    var s=String(value||'').trim();
    return /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(s)?s:fallback;
  }
  function safeSize(value,fallback,min,max){
    var n=Number(value);
    return (Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback)+'px';
  }
  card.style.setProperty('--gacha-reward-text-color',safeColor(settings.rewardTextColor,'#99521f'));
  card.style.setProperty('--gacha-reward-text-size',safeSize(settings.rewardTextSize,34,12,65));
  card.style.setProperty('--gacha-reward-prize-color',safeColor(settings.rewardPrizeColor,'#d27b2f'));
  card.style.setProperty('--gacha-reward-prize-size',safeSize(settings.rewardPrizeSize,54,14,90));
}
function init(){if(ready)return;stage=el('machine-stage');var lever=el('gacha-lever');if(!stage||!lever||!el('result-name')||!el('result-prize'))return;ready=true;applyAssets();applyRewardCardStyle();applyRewardCardImage();hideGacha();status('PRÊT ✓ — attente points Twitch');}
window.addEventListener('onWidgetLoad',function(e){settings=Object.assign(settings,(e.detail&&e.detail.fieldData)||{});SFX_VOLUME=Math.min(1,Math.max(0,Number(settings.soundVolume==null?32:settings.soundVolume)/100));loadReceived=true;init();applyAssets();applyRewardCardStyle();applyRewardCardImage();if(ready){hideGacha();status('PRÊT ✓ — attente points Twitch')}});
// Endpoint public en lecture seule : aucun secret dans StreamElements.
var GACHA_API='';
var gachaQueue=[];var processingGacha=false;var displayedIds=Object.create(null);
function enqueueGacha(item){gachaQueue.push(item);processGachaQueue();}
async function processGachaQueue(){
  if(processingGacha)return;
  processingGacha=true;
  while(gachaQueue.length){
    var item=gachaQueue.shift();
    var result=null;
    for(var attempt=0;attempt<24;attempt++){
      try{
        GACHA_API=String(settings.workerUrl||'').trim().replace(/\/+$/,'');
        if(!/^https:\/\//i.test(GACHA_API))break;
        var url=GACHA_API+'/gacha/result?user='+encodeURIComponent(item.username)+
          '&since='+item.since+'&redemption_id='+encodeURIComponent(item.redemptionId||'');
        var response=await fetch(url,{cache:'no-store'});
        if(response.ok){var payload=await response.json();
          if(payload.result&&!displayedIds[payload.result.redemption_id]){
            result=payload.result;break;
          }
        }
      }catch(error){console.warn('Gacha : attente Cloudflare',error);}
      await new Promise(function(resolve){setTimeout(resolve,850);});
    }
    if(!result){console.warn('Gacha : aucun tirage confirmé par Twitch pour',item.username);continue;}
    displayedIds[result.redemption_id]=true;
    var index=Number(result.prize_id);
    if(!Number.isInteger(index)||index<1||index>10)continue;
    var prize={name:String(settings['lot'+index]||'Lot '+index),image:String(settings['image'+index]||'')};
    while(busy)await new Promise(function(resolve){setTimeout(resolve,250);});
    draw(item.display,prize);
    while(busy)await new Promise(function(resolve){setTimeout(resolve,250);});
  }
  processingGacha=false;
}

// Échanges natifs Twitch : conserve le format validé et accepte les variantes StreamElements.
var seenRedemptions=Object.create(null);
function cleanRewardTitle(value){
  return String(value==null?'':value).normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase();
}
window.addEventListener('onEventReceived',function(e){
  var detail=(e&&e.detail)||{};
  var event=detail.event||{};
  var data=event.data||{};
  var listener=String(detail.listener||'').toLowerCase();
  var type=String(event.type||data.type||'').toLowerCase();
  // « event » + « channelPointsRedemption » est le format Twitch déjà confirmé.
  // Les autres noms sont acceptés pour les variations de l'overlay StreamElements.
  var isPoints=(type==='channelpointsredemption'||type==='channelpoints'||
    type==='channel-points-redemption'||type==='channel_points_redemption'||
    listener==='channelpointsredemption');
  if(!isPoints)return;
  var redemption=data.redemption;
  var title=typeof redemption==='string'?redemption:
    (redemption&&typeof redemption==='object'?(redemption.title||redemption.reward&&redemption.reward.title):'');
  title=title||data.rewardTitle||data.reward&&data.reward.title||event.rewardTitle||event.title||'';
  var expected=String(settings.twitchRewardTitle||'Machine Gacha').trim();
  if(cleanRewardTitle(title)!==cleanRewardTitle(expected))return;
  var id=String(event.activityId||event._id||data.redemptionId||
    (redemption&&typeof redemption==='object'&&redemption.id)||data.id||'');
  if(id&&seenRedemptions[id])return;
  if(id){
    seenRedemptions[id]=true;
    window.setTimeout(function(){delete seenRedemptions[id];},60000);
  }
  var username=String(data.username||data.user_name||
    data.user&&data.user.name||data.displayName||'').trim().toLowerCase();
  if(!/^[a-z0-9_]{3,25}$/.test(username)) {console.warn('Gacha : identifiant Twitch absent');return;}
  var display=String(data.displayName||data.username||username);
  // File d'attente : ne pas perdre un gain si une animation est en cours.
  enqueueGacha({username:username,display:display,redemptionId:id,since:Math.floor(Date.now()/1000)-12});
});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.addEventListener('load',init);
})();
