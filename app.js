const $=s=>document.querySelector(s),setup=$('#setup'),game=$('#game'),finish=$('#finish');
const researcherModeAccess=new URLSearchParams(window.location.search).get('researcher')==='1';let researcherControlsEnabled=researcherModeAccess;
const RESEARCHER_DB_KEY='canopy-researcher-db-v1';
let totalPausedMs=0;
let pauseStartedAt=null;
let dbReturnScreen='setup';
let missionRewardHandle=null;
let sessionStartedAt=null;
let mode='all',timerHandle=null,lastTick=0,lastPersist=0,levelRendered=false,paused=false,audioContext=null,events=[],results=[],stageDurations=[],condition,storyCondition,participant,session,consentTimestamp=null,postSurveyAnswers=null,surveyPreviewMode=false,bonusIntroHandle=null,levelIndex=0,stageMainIndex=0,stageElapsedMs=0,visited=[],redoStack=[],active=false,attempt=0,levelElapsedMs=0,totalActiveMs=0,firstFiveElapsedMs=0,dailyUsedMs=0,dailyState=null,todayKey='',dayNumber=1,activeLevels=[],bonusIntroShown=false,guideSlideIndex=0,conditionSlideIndex=0,conditionSlidesPassed=false,conditionSlidePurpose='start',conditionSlideSet=[],conditionSlideHandle=null,pendingCompletedLevel=null,completionTransitionActive=false,practiceSuccessHandle=null,practiceIndex=0,practiceVisited=[],practiceActive=false,practiceComplete=false;
const transitionTimers=new Map();let transitionTimersPaused=false;
function syncPauseButton(){const timedMissionSlide=!$('#conditionSlides').classList.contains('hidden')&&['first-level','level'].includes(conditionSlidePurpose);const visible=!game.classList.contains('hidden')||!$('#practiceScreen').classList.contains('hidden')||timedMissionSlide;$('#pauseGame').classList.toggle('hidden',!visible)}
function preloadIntroSlides(){for(const src of GUIDE_SLIDES){const image=new Image();image.src=src}}

// Preload all environment background images to eliminate the first-level loading delay
function preloadSceneImages() {
  const currentCondition = condition || 'green';
  const paths = Object.values(STUDY_CONFIG.stimulusPairs).map(pair => pair[currentCondition]).filter(Boolean);
  paths.forEach(path => {
    const img = new Image();
    img.src = path;
  });
}

new MutationObserver(syncPauseButton).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']});
syncPauseButton();
const now=()=>performance.now(),key=(r,c)=>`${r},${c}`,LEVEL_BLOCK_MS=3*60*1000,LEVELS_6_10_BLOCK_MS=2*60*1000,DAYS=STUDY_CONFIG.targetDays,GUIDE_SLIDES=['assets/tutorial/intro-01.gif','assets/tutorial/intro-02.gif','assets/tutorial/intro-03.gif','assets/tutorial/intro-04.gif'],CONDITION_GUIDE_SLIDES={'green-green':['assets/condition-intros/green-intro-01.gif','assets/condition-intros/green-intro-02.gif','assets/condition-intros/green-level-01.gif','assets/condition-intros/green-start.gif'],'nongreen-nongreen':['assets/condition-intros/grey-intro-01.gif','assets/condition-intros/grey-intro-02.gif','assets/condition-intros/grey-level-01.gif','assets/condition-intros/grey-start.gif'],'green-nongreen':['assets/condition-intros/grey-intro-01.gif','assets/condition-intros/grey-intro-02.gif','assets/condition-intros/cross-green-path-city-story.gif','assets/condition-intros/green-start.gif'],'nongreen-green':['assets/condition-intros/green-intro-01.gif','assets/condition-intros/green-intro-02.gif','assets/condition-intros/cross-city-path-green-story.gif','assets/condition-intros/grey-start.gif']},CONDITION_STORY_DIRS={'green-green':'green-green','nongreen-nongreen':'nongreen-nongreen','green-nongreen':'nongreen-nongreen','nongreen-green':'nongreen-green'},PUZZLE_START_SLIDES={'green-green':'assets/condition-intros/green-start.gif','nongreen-nongreen':'assets/condition-intros/grey-start.gif','green-nongreen':'assets/condition-intros/green-start.gif','nongreen-green':'assets/condition-intros/grey-start.gif'},PRACTICE_LEVELS=[{width:2,height:2,path:[[0,0],[0,1],[1,1],[1,0]]},{width:3,height:2,path:[[0,0],[0,1],[0,2],[1,2],[1,1],[1,0]]}];
function clearTransition(name){const timer=transitionTimers.get(name);if(timer)clearTimeout(timer.handle);transitionTimers.delete(name)}
function scheduleTransition(name,callback,delay){clearTransition(name);const timer={callback,remaining:delay,deadline:0,handle:null};transitionTimers.set(name,timer);if(!transitionTimersPaused)runTransition(name,timer)}
function runTransition(name,timer){timer.deadline=now()+timer.remaining;timer.handle=setTimeout(()=>{if(transitionTimers.get(name)!==timer)return;transitionTimers.delete(name);timer.handle=null;timer.callback()},timer.remaining)}
function pauseTransitions(){if(transitionTimersPaused)return;transitionTimersPaused=true;for(const timer of transitionTimers.values()){timer.remaining=Math.max(0,timer.deadline-now());clearTimeout(timer.handle);timer.handle=null}document.body.classList.add('transitions-paused')}
function resumeTransitions(){if(!transitionTimersPaused)return;transitionTimersPaused=false;document.body.classList.remove('transitions-paused');for(const [name,timer] of transitionTimers)if(timer.handle===null)runTransition(name,timer)}
function stageLimitMs(mainIndex=stageMainIndex){return mainIndex>=5&&mainIndex<10?LEVELS_6_10_BLOCK_MS:LEVEL_BLOCK_MS}
function stageTimeLimitSchedule(){return {levels_1_5_shared_ms:LEVEL_BLOCK_MS,levels_6_10_each_ms:LEVELS_6_10_BLOCK_MS,levels_11_20_each_ms:LEVEL_BLOCK_MS}}
function dateKey(d=new Date()){return d.toISOString().slice(0,10)}
function dayDiff(a,b){return Math.floor((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000)}
function format(ms){const s=Math.max(0,Math.floor(ms/1000));return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`}
function newParticipantNumber(){const bytes=new Uint32Array(1);if(window.crypto?.getRandomValues)crypto.getRandomValues(bytes);else bytes[0]=Math.floor(Math.random()*0xffffffff);return String(10000000+(bytes[0]%90000000))}
function localTimeRecord(date){return {utc:date.toISOString(),local:date.toLocaleString(),time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone||'unknown'}}
function storageKey(code){return `canopy-study-v1-${encodeURIComponent(code.toLowerCase())}`}
function bonusLedgerKey(code){const ledgerIdentity=mode==='all'?session:code;return `canopy-bonus-seen-v1-${encodeURIComponent(String(ledgerIdentity||'session').toLowerCase())}`}
function usedBonusIds(){try{return JSON.parse(localStorage.getItem(bonusLedgerKey(participant))||'[]')}catch{return []}}
function recordBonusSeen(level){if(!level?.bonus)return;const used=new Set(usedBonusIds());used.add(level.id);localStorage.setItem(bonusLedgerKey(participant),JSON.stringify([...used]));if(dailyState)dailyState.bonus_used_ids=[...used]}
function availableBonusIds(){const used=new Set(usedBonusIds());return BONUS_LEVELS.filter(level=>!used.has(level.id)).map(level=>level.id)}
function studyGroupId(){return `${condition||'green'}-${storyCondition||condition||'green'}`}
function assign(){return researcherControlsEnabled?$('#conditionGroup').value.split('-')[0]:(STUDY_CONFIG.participantCondition||'green')}
function assignStoryCondition(){return researcherControlsEnabled?$('#conditionGroup').value.split('-')[1]:(STUDY_CONFIG.participantStoryCondition||STUDY_CONFIG.participantCondition||'green')}
function shuffledBonusIds(){const ids=availableBonusIds();for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]]}return ids}
function gameLevels(order=shuffledBonusIds()){return [...LEVELS,...order.map(id=>BONUS_LEVELS.find(level=>level.id===id)).filter(Boolean)]}
function sceneSlotAt(index){return activeLevels[index]?.bonus?stageMainIndex:index}
function scenePairAt(index){const order=STUDY_CONFIG.stimulusPairOrder,slot=sceneSlotAt(index);return Number(order[slot<20?slot:(slot-20)%order.length])}
function sceneAssetFor(index){const slot=sceneSlotAt(index),pair=scenePairAt(index),path=STUDY_CONFIG.stimulusPairs[String(pair)]?.[condition];return {pair,path,slot}}
function applyScene(level){const scene=sceneAssetFor(levelIndex);$('#environment').style.backgroundImage=scene.path?`url("${scene.path}")`:'';return scene}
function freshDailyState(){return {participant,mode:'daily',condition:assign(),story_condition:assignStoryCondition(),started_on_utc:todayKey,stimulus_pair_order:[...STUDY_CONFIG.stimulusPairOrder],bonus_order:shuffledBonusIds(),bonus_used_ids:usedBonusIds(),results:[],events:[],stage_results:[],daily_used_ms:{},attempts_by_puzzle:{},level_elapsed_ms:0,stage_elapsed_ms:0,stage_main_index:0,first_five_elapsed_ms:0,total_active_ms:0,total_paused_ms:0,status:'in_progress',sessions:[],visit_count:0,bonus_intro_shown:false,progress_version:'timed-stage-bonus-v2'}}
function persistState(){if(mode!=='daily'||!dailyState)return;dailyState.participant=participant;dailyState.condition=condition;dailyState.story_condition=storyCondition;dailyState.stimulus_pair_order=[...STUDY_CONFIG.stimulusPairOrder];dailyState.bonus_used_ids=usedBonusIds();dailyState.next_level=levelIndex;dailyState.stage_main_index=stageMainIndex;dailyState.stage_elapsed_ms=Math.round(stageElapsedMs);dailyState.stage_results=stageDurations;dailyState.results=results;dailyState.events=events;dailyState.total_active_ms=Math.round(totalActiveMs);dailyState.total_paused_ms=Math.round(totalPausedMs);dailyState.level_elapsed_ms=Math.round(levelElapsedMs);dailyState.first_five_elapsed_ms=Math.round(firstFiveElapsedMs);dailyState.daily_used_ms[todayKey]=Math.round(dailyUsedMs);dailyState.days_played=Object.values(dailyState.daily_used_ms).filter(ms=>ms>0).length;dailyState.level_time_limit_ms=stageLimitMs();dailyState.stage_time_limit_schedule_ms=stageTimeLimitSchedule();dailyState.target_days=DAYS;localStorage.setItem(storageKey(participant),JSON.stringify(dailyState))}
function emit(type,data={}){const current=activeLevels[levelIndex],scene=sceneAssetFor(levelIndex);events.push({type,session_id:session,participant_code:participant||null,condition,path_condition:condition,story_condition:storyCondition,study_group_id:`path-${condition}__story-${storyCondition}`,scene_pair_id:scene.pair,scene_asset_id:scene.path||null,scene_slot_index:scene.slot+1,study_mode:mode,study_day:mode==='daily'?dayNumber:null,client_time:new Date().toISOString(),active_elapsed_ms:Math.round(totalActiveMs),level_elapsed_ms:Math.round(levelElapsedMs),level:current?(current.bonus?`extra-${current.bonusIndex}`:`${LEVELS.indexOf(current)+1}`):null,level_id:current?.id||null,level_type:current?.bonus?'bonus':'main',puzzle_name:current?.name||null,...data});persistState()}

function slideEffect(){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;try{audioContext||=new Audio();if(audioContext.state==='suspended')audioContext.resume();const length=Math.floor(audioContext.sampleRate*.32),buffer=audioContext.createBuffer(1,length,audioContext.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<length;i++){const progress=i/length,envelope=Math.sin(Math.PI*progress);data[i]=(Math.random()*2-1)*envelope*.9}const source=audioContext.createBufferSource(),filter=audioContext.createBiquadFilter(),gain=audioContext.createGain(),time=audioContext.currentTime;source.buffer=buffer;filter.type='lowpass';filter.frequency.setValueAtTime(4200,time);filter.frequency.exponentialRampToValueAtTime(520,time+.3);gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(.22,time+.025);gain.gain.exponentialRampToValueAtTime(.0001,time+.32);source.connect(filter);filter.connect(gain);gain.connect(audioContext.destination);source.start(time);source.stop(time+.33)}catch{}}
function magicalSuccess(){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;try{audioContext||=new Audio();if(audioContext.state==='suspended')audioContext.resume();const notes=[784,988,1175,1568,1760],start=audioContext.currentTime;notes.forEach((frequency,index)=>{const oscillator=audioContext.createOscillator(),gain=audioContext.createGain(),time=start+index*.075;oscillator.type='sine';oscillator.frequency.setValueAtTime(frequency,time);gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(index===4?.035:.055,time+.012);gain.gain.exponentialRampToValueAtTime(.0001,time+.58);oscillator.connect(gain);gain.connect(audioContext.destination);oscillator.start(time);oscillator.stop(time+.6)})}catch{}}
function rewardChime(){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;try{audioContext||=new Audio();if(audioContext.state==='suspended')audioContext.resume();const notes=[523.25,659.25,783.99,1046.5],start=audioContext.currentTime;notes.forEach((frequency,index)=>{const oscillator=audioContext.createOscillator(),gain=audioContext.createGain(),time=start+index*.085;oscillator.type='sine';oscillator.frequency.setValueAtTime(frequency,time);gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(index===3?.07:.052,time+.025);gain.gain.exponentialRampToValueAtTime(.0001,time+.78);oscillator.connect(gain);gain.connect(audioContext.destination);oscillator.start(time);oscillator.stop(time+.8)})}catch{}}
function pianoTone(step=0,success=false){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;try{audioContext||=new Audio();if(audioContext.state==='suspended')audioContext.resume();const scale=[60,62,64,67,69,72,74],notes=success?[60,64,67,72]:[scale[((step%scale.length)+scale.length)%scale.length]];const start=audioContext.currentTime;notes.forEach((midi,i)=>{const when=start+(success?i*0.075:0),freq=440*Math.pow(2,(midi-69)/12),partials=[[1,'triangle',0.12],[2,'sine',0.035],[3,'sine',0.012]];partials.forEach(([ratio,wave,volume])=>{const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type=wave;osc.frequency.value=freq*ratio;gain.gain.setValueAtTime(0.0001,when);gain.gain.exponentialRampToValueAtTime(volume,when+0.008);gain.gain.exponentialRampToValueAtTime(0.0001,when+0.42);osc.connect(gain);gain.connect(audioContext.destination);osc.start(when);osc.stop(when+0.44)})})}catch{}}

function applyBrightness(){$('#scene').style.setProperty('--scene-brightness',String(STUDY_CONFIG.backgroundBrightness??1))}
function showNotice(title,message,eyebrow='SESSION UPDATE'){game.classList.add('hidden');setup.classList.add('hidden');finish.classList.remove('hidden');$('#finishTitle').textContent=title;$('#finishEyebrow').textContent=eyebrow;if(researcherControlsEnabled)message+=`\n\nStage times: ${stageDurations.length?stageDurations.map(x=>`${x.stage_label} ${format(x.stage_elapsed_ms)}`).join(' · '):'current stage '+format(stageElapsedMs)}\nTotal game time: ${format(totalActiveMs)}`;$('#summary').textContent=message}
function clearBonusIntro(){clearTransition('completion');clearTransition('bonus-intro');clearTransition('story');clearTransition('reward');bonusIntroHandle=null;conditionSlideHandle=null;missionRewardHandle=null;$('#bonusIntro').classList.add('hidden');$('#missionReward').classList.add('hidden')}
function start(){
 clearBonusIntro();paused=false;$('#pauseScreen').classList.add('hidden');completionTransitionActive=false;pendingCompletedLevel=null;
 if(!$('#consent').checked){alert('Please confirm consent before starting.');return}
 if($('#brightnessCheck').value!=='yes'){alert('Please set your phone brightness between 60% and 80%, then select Yes before starting.');return}
 mode=$('#studyMode').value;if(mode==='all'){if(!conditionSlidesPassed||!participant)participant=newParticipantNumber()}else participant=$('#participant').value.trim();postSurveyAnswers=null;todayKey=dateKey();dailyState=null;if(mode==='test'&&!researcherControlsEnabled){alert('Researcher test mode is only available when researcher controls are enabled.');return}if(mode!=='all'&&!participant){alert('Enter the same participant code in every study stage so extra paths are not repeated.');return}
 if(!conditionSlidesPassed){let selectedCondition=assign(),selectedStory=assignStoryCondition();if(mode==='daily'){try{const saved=JSON.parse(localStorage.getItem(storageKey(participant))||'null');if(saved?.condition)selectedCondition=saved.condition;if(saved?.story_condition)selectedStory=saved.story_condition}catch{}}condition=selectedCondition;storyCondition=selectedStory;beginConditionSlides(studyGroupId());return}
 conditionSlidesPassed=false;
 if(mode==='daily'){
  const saved=localStorage.getItem(storageKey(participant));if(saved){try{dailyState=JSON.parse(saved)}catch{dailyState=null}}
  if(dailyState&&dailyState.mode!=='daily'){alert('This participant code is already in use for a different study stage.');return}
  if(!dailyState)dailyState=freshDailyState();
  if(!Array.isArray(dailyState.results))dailyState.results=[];if(!Array.isArray(dailyState.events))dailyState.events=[];if(!Array.isArray(dailyState.sessions))dailyState.sessions=[];if(!dailyState.attempts_by_puzzle)dailyState.attempts_by_puzzle={};if(!Array.isArray(dailyState.bonus_order))dailyState.bonus_order=shuffledBonusIds();if(!dailyState.daily_used_ms||typeof dailyState.daily_used_ms!=='object')dailyState.daily_used_ms={};if(!Array.isArray(dailyState.stimulus_pair_order))dailyState.stimulus_pair_order=[...STUDY_CONFIG.stimulusPairOrder];
  condition=dailyState.condition;storyCondition=dailyState.story_condition||condition;dayNumber=dayDiff(todayKey,dailyState.started_on_utc)+1;if(dayNumber>DAYS&&dailyState.status==='in_progress'){dailyState.status='incomplete_at_day14';dailyState.day14_status_recorded_on_utc=todayKey}
  dailyUsedMs=dailyState.daily_used_ms[todayKey]||0;results=dailyState.results;events=dailyState.events;stageDurations=Array.isArray(dailyState.stage_results)?dailyState.stage_results:[];totalActiveMs=dailyState.total_active_ms||0;totalPausedMs=dailyState.total_paused_ms||0;levelIndex=Math.max(0,Math.min(Number(dailyState.next_level)||0,LEVELS.length+dailyState.bonus_order.length));levelElapsedMs=dailyState.level_elapsed_ms||0;firstFiveElapsedMs=dailyState.first_five_elapsed_ms||0;stageMainIndex=Number.isInteger(dailyState.stage_main_index)?dailyState.stage_main_index:Math.min(levelIndex,LEVELS.length-1);stageElapsedMs=Number.isFinite(dailyState.stage_elapsed_ms)?dailyState.stage_elapsed_ms:(levelIndex<5?firstFiveElapsedMs:levelElapsedMs);activeLevels=gameLevels(dailyState.bonus_order);bonusIntroShown=Boolean(dailyState.bonus_intro_shown);dailyState.progress_version='timed-stage-bonus-v2';dailyState.visit_count=(dailyState.visit_count||0)+1;
  skipSeenBonusLevels();
 }else{condition=assign();storyCondition=assignStoryCondition();activeLevels=gameLevels();levelIndex=0;stageMainIndex=0;stageElapsedMs=0;stageDurations=[];results=[];events=[];totalActiveMs=0;totalPausedMs=0;levelElapsedMs=0;firstFiveElapsedMs=0;dailyUsedMs=0;dayNumber=1;bonusIntroShown=false}
 
 // Call the preload function before rendering starts to cache background images
 preloadSceneImages();

 if(levelIndex>=activeLevels.length){if(mode==='daily'&&['completed_early','completed_in_window','completed_after_window'].includes(dailyState.status)){showNotice('Study complete','All available levels have already been reached.');return}finishStudy();return}
 session=crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;sessionStartedAt=new Date();pauseStartedAt=null;active=false;lastPersist=now();setup.classList.add('hidden');finish.classList.add('hidden');game.classList.remove('hidden');syncPauseButton();applyBrightness();updateConditionLabel();$('#conditionTag').disabled=!researcherControlsEnabled;$('#researcherToolsToggle').classList.toggle('hidden',!researcherControlsEnabled);$('#researcherToolsPanel').classList.add('hidden');$('#researcherToolsToggle').setAttribute('aria-expanded','false');
 if(mode==='daily')dailyState.sessions.push({session_id:session,utc_date:todayKey,started_at:new Date().toISOString(),visit_number:dailyState.visit_count,consent_version:'participant-info-consent-v2-draft',consent_confirmed_at:consentTimestamp,phone_brightness_confirmed:true,phone_brightness_range_percent:'60-80'});
 saveToResearcherDb('in_progress');
 emit('session_started',{device:'mobile-web',config_version:STUDY_CONFIG.version,participant_number:participant,session_started_at:localTimeRecord(sessionStartedAt),consent_version:'participant-info-consent-v2-draft',consent_confirmed_at:consentTimestamp,consent_confirmed:$('#consent').checked,condition_assignment:{path_condition:condition,story_condition:storyCondition,group_id:`path-${condition}__story-${storyCondition}`,source:researcherControlsEnabled?'researcher_selector':'participant_configuration'},started_on_utc:mode==='daily'?dailyState.started_on_utc:null,visit_number:mode==='daily'?dailyState.visit_count:1,level_time_limit_ms:stageLimitMs(),stage_time_limit_schedule_ms:stageTimeLimitSchedule(),main_levels:'1-20',phone_brightness_confirmed:$('#brightnessCheck').value==='yes',phone_brightness_range_percent:'60-80',brightness_self_reported:true});render();lastTick=now();clearInterval(timerHandle);timerHandle=setInterval(tick,250);updateTimer();
}
function nextUnusedBonusIndex(){const used=new Set(usedBonusIds());for(let i=LEVELS.length;i<activeLevels.length;i++){if(!used.has(activeLevels[i].id))return i}return -1}
function recordStageDuration(mainIndex,reason='stage_ended'){const stageLabel=mainIndex<5?'Levels 1–5':`Level ${mainIndex+1}`,record={stage_id:mainIndex<5?'levels-1-5':`level-${mainIndex+1}`,stage_label:stageLabel,stage_main_index:mainIndex,stage_elapsed_ms:Math.round(stageElapsedMs),time_limit_ms:stageLimitMs(mainIndex),duration_minutes:Number((stageElapsedMs/60000).toFixed(2)),reason,completed_at:new Date().toISOString()};stageDurations.push(record);emit('stage_completed',record);if(dailyState){dailyState.stage_results=stageDurations;persistState()}}
function chooseResearcherLevel(){if(!researcherControlsEnabled)return;const selected=Number($('#researcherLevel').value),target=Math.max(0,Math.min(LEVELS.length-1,selected));if(target===levelIndex)return;if(stageElapsedMs>0)recordStageDuration(stageMainIndex,'researcher_level_change');emit('researcher_level_selected',{from_level_index:levelIndex,to_level_index:target,from_level:levelIndex+1,to_level:target+1});active=false;levelRendered=false;levelIndex=target;stageMainIndex=target;stageElapsedMs=0;levelElapsedMs=0;firstFiveElapsedMs=target<5?0:firstFiveElapsedMs;bonusIntroShown=false;if(dailyState){dailyState.next_level=levelIndex;dailyState.stage_main_index=stageMainIndex;dailyState.stage_elapsed_ms=0;dailyState.level_elapsed_ms=0;dailyState.bonus_intro_shown=false;persistState()}$('#researcherToolsPanel').classList.add('hidden');$('#researcherToolsToggle').setAttribute('aria-expanded','false');render()}
function missionCompleted(mainIndex){if(mainIndex<5)return LEVELS.slice(0,5).every(level=>results.some(result=>result.puzzle_id===level.id&&result.completed));const mission=LEVELS[mainIndex];return Boolean(mission&&results.some(result=>result.puzzle_id===mission.id&&result.completed))}
const GREEN_DESTINATIONS=['Riverbank','Forest','Orchard','Mangrove Coast','Peat Swamp Forest','Herb Garden','Science Lab','Hillside Farm','Rice Field','City Street','Highland Forest','Recreation Park','Busy Road','Rooftop Garden','Vegetable Farm','Restored Forest'];
const CITY_DESTINATIONS=['Library','Phone Shop','Ice-Cream Shop','Bus Station','Music Hall','Bank','Convenience Store','Museum','Paint Shop','Shopping Mall','Post Office','Town Square','Camera Shop','Car Park','Airport','Office Tower'];
function missionDestination(missionIndex){const slideNumber=missionIndex<5?1:missionIndex-3,destinations=storyCondition==='green'?GREEN_DESTINATIONS:CITY_DESTINATIONS;return destinations[slideNumber-1]||destinations[0]}
function showMissionReward(completed,missionIndex,onDone,countAgainstStageTime=false){clearBonusIntro();const sharedMission=missionIndex<5,plant=storyCondition==='green',reward=plant?(completed?'plant-seed':'seed-pack'):(completed?'bus-ticket':'small-bus-ticket'),destination=missionDestination(missionIndex),overlay=$('#missionReward');overlay.dataset.reward=reward;$('#rewardStatus').textContent=completed?'COMPLETE':'NOT COMPLETE';$('#rewardTitle').textContent=reward==='plant-seed'?'PLANT SEED':reward==='seed-pack'?'SMALL SEED PACK':reward==='bus-ticket'?'BUS TICKET':'SMALL BUS TICKET';$('#rewardMessage').textContent=completed?(sharedMission?'You completed the five-level mission in time.':'You completed this level in time.'):(sharedMission?'Your mission was unfinished when time ran out.':'This level was unfinished when time ran out.');$('#rewardDestination').textContent=`You have arrived at your destination: ${destination}!`;completionTransitionActive=countAgainstStageTime;levelRendered=countAgainstStageTime;overlay.classList.remove('hidden');rewardChime();emit('mission_reward_shown',{reward_unit:sharedMission?'levels-1-5-mission':`level-${missionIndex+1}`,mission_stage:sharedMission?'levels-1-5':`level-${missionIndex+1}`,mission_completed:completed,reward_type:reward,destination,story_slide_number:missionIndex<5?1:missionIndex-3,display_duration_ms:5000});scheduleTransition('reward',()=>{overlay.classList.add('hidden');missionRewardHandle=null;if(countAgainstStageTime){completionTransitionActive=false;levelRendered=false}onDone()},5000)}
function advanceToNextMain(mainIndex=stageMainIndex){const completed=missionCompleted(mainIndex);recordStageDuration(mainIndex,mode==='test'?'completed':'stage_ended');levelIndex=mainIndex+1;stageMainIndex=levelIndex;stageElapsedMs=0;levelElapsedMs=0;bonusIntroShown=false;if(stageMainIndex<5)firstFiveElapsedMs=0;if(dailyState){dailyState.bonus_intro_shown=false;dailyState.next_level=levelIndex;dailyState.stage_main_index=stageMainIndex;dailyState.stage_elapsed_ms=0;persistState()}const continueToNext=()=>{if(levelIndex>=LEVELS.length)finishStudy();else beginLevelStorySlides(activeLevels[levelIndex])};if(completed)continueToNext();else showMissionReward(false,mainIndex,continueToNext)}
function startBonusOrAdvance(mainIndex){const next=nextUnusedBonusIndex();stageMainIndex=mainIndex;if(levelBudget()>0&&next>=0){levelIndex=next;levelElapsedMs=0;render()}else advanceToNextMain(mainIndex)}
function skipSeenBonusLevels(){if(levelIndex<LEVELS.length||!usedBonusIds().includes(activeLevels[levelIndex]?.id))return;const next=nextUnusedBonusIndex();if(next>=0){levelIndex=next;levelElapsedMs=0;bonusIntroShown=true}else advanceToNextMain(stageMainIndex)}
function levelBudget(){return mode==='test'?Infinity:Math.max(0,stageLimitMs()-stageElapsedMs)}
function tick(){const t=now();if(paused){lastTick=t;return}if(lastTick&&document.visibilityState==='visible'&&!game.classList.contains('hidden')){const elapsed=Math.max(0,t-lastTick);totalActiveMs+=elapsed;if(mode==='daily')dailyUsedMs+=elapsed;if(levelRendered){const delta=mode==='test'?elapsed:Math.min(levelBudget(),elapsed);stageElapsedMs+=delta;levelElapsedMs+=delta;if(stageMainIndex<5)firstFiveElapsedMs=stageElapsedMs}}lastTick=t;if(mode==='daily'&&dateKey()!==todayKey)rollStudyDay();if(levelRendered&&levelBudget()<=0){if(completionTransitionActive){updateTimer();return}advanceOnTimeout();return}updateTimer();if(mode==='daily'&&t-lastPersist>1500){persistState();lastPersist=t}}
function rollStudyDay(){persistState();todayKey=dateKey();dayNumber=dayDiff(todayKey,dailyState.started_on_utc)+1;dailyUsedMs=dailyState.daily_used_ms[todayKey]||0;if(dayNumber>DAYS&&dailyState.status==='in_progress'){dailyState.status='incomplete_at_day14';dailyState.day14_status_recorded_on_utc=todayKey}emit('study_day_changed',{day_number:dayNumber})}
function updateTimer(){const level=activeLevels[levelIndex];if(researcherControlsEnabled){$('#stageUsed').textContent=format(stageElapsedMs);$('#totalUsed').textContent=format(totalActiveMs);$('#stageHistory').textContent=`Completed stages: ${stageDurations.length?stageDurations.map(x=>`${x.stage_label} ${format(x.stage_elapsed_ms)}`).join(' · '):'—'}`}if(mode==='test'){$('#timerLabel').textContent='TEST MODE · NO TIMER';$('#timer').textContent='—';return}const left=levelBudget();$('#timerLabel').textContent=level?.bonus?`EXTRA PATH · ${stageMainIndex<5?'LEVELS 1–5':'LEVEL '+(stageMainIndex+1)} · TIME LEFT`:stageMainIndex<5?'LEVELS 1–5 · SHARED TIME LEFT':`LEVEL ${stageMainIndex+1} · TIME LEFT`;$('#timer').textContent=format(left)}
document.addEventListener('visibilitychange',()=>{lastTick=now();persistState()});window.addEventListener('pagehide',()=>{if(mode==='daily')persistState()});
function render(){
  clearBonusIntro();
  const level=activeLevels[levelIndex],grid=$('#grid');
  levelRendered=false;visited=[];redoStack=[];active=false;
  if(!level){finishStudy();return}
  const playable=level.cells.filter(c=>c.kind==='S'||c.kind==='#'||c.kind==='E'),bounds={minR:Math.min(...playable.map(c=>c.r)),maxR:Math.max(...playable.map(c=>c.r)),minC:Math.min(...playable.map(c=>c.c)),maxC:Math.max(...playable.map(c=>c.c))};
  bounds.width=bounds.maxC-bounds.minC+1;
  bounds.height=bounds.maxR-bounds.minR+1;
  const scene=applyScene(level);
  $('#sceneTag').textContent=`Matched scene ${scene.pair} · ${condition==='green'?'green':'city'} version`;
  $('#reset').disabled=false;
  const startCell=level.cells.find(c=>c.kind==='S');
  attempt=dailyState?(dailyState.attempts_by_puzzle?.[level.id]||0):0;
  if(level.bonus)recordBonusSeen(level);
  const showBonusIntro=Boolean(level.bonus&&!bonusIntroShown);
  if(showBonusIntro){
    bonusIntroShown=true;
    if(dailyState){dailyState.bonus_intro_shown=true;persistState()}
    emit('extra_challenges_started',{available_extra_paths:activeLevels.length-levelIndex,intro_duration_ms:5000,countdown_continues:true})
  }
  grid.innerHTML='';
  grid.style.gridTemplateColumns=`repeat(${bounds.width},minmax(0,1fr))`;
  grid.style.gridTemplateRows=`repeat(${bounds.height},minmax(0,1fr))`;
  fitGrid(level,bounds);
  $('#levelLabel').textContent=level.bonus?`EXTRA PATH ${level.bonusIndex} / ${BONUS_LEVELS.length}`:`LEVEL ${LEVELS.indexOf(level)+1} / ${LEVELS.length}`;
  $('#levelTitle').textContent=level.noEnd?'':'Cover every square';
  
  const endpointGuide=$('.endpoint-guide');
  if(endpointGuide){
    if(level.noEnd){
      endpointGuide.innerHTML='<span><b>S</b> Start</span><span class="guide-arrow" aria-hidden="true">→</span><span>No fixed endpoint <b>E</b></span>';
    }else{
      endpointGuide.innerHTML='<span><b>S</b> Start</span><span class="guide-arrow" aria-hidden="true">→</span><span>Finish <b>E</b></span>';
    }
  }

  if(showBonusIntro){
    const copy=$('#bonusIntro .bonus-intro-copy');
    copy.querySelector('strong').textContent='MORE CHALLENGING PATH';
    copy.querySelector('span').textContent='EXTRA PATH'
  }
  $('#progress').textContent=`0 / ${targetCount(level)}`;
  $('#hint').textContent='';
  if(researcherControlsEnabled&&!level.bonus)$('#researcherLevel').value=String(levelIndex);

  for(const cell of level.cells){
    if(cell.kind==='X')continue;
    const row=cell.r-bounds.minR,column=cell.c-bounds.minC;
    if(cell.kind==='.'&&(row<0||column<0||row>=bounds.height||column>=bounds.width))continue;
    const el=document.createElement('div');
    el.style.gridRow=row+1;
    el.style.gridColumn=column+1;
    el.dataset.cell=key(cell.r,cell.c);
    const isEnd=!level.noEnd&&(cell.kind==='E'||(level.end[0]===cell.r&&level.end[1]===cell.c));
    if(cell.kind==='.'){
      el.className='hole';
      el.setAttribute('aria-hidden','true')
    }else{
      const tileKind=cell.kind==='S'?'S':isEnd?'E':'#';
      el.className='tile'+(tileKind==='S'?' start':'')+(tileKind==='E'?' end':'');
      el.dataset.kind=tileKind;
      el.textContent=tileKind==='S'?'S':tileKind==='E'?'E':'';
      el.setAttribute('aria-label',tileKind==='S'?'Start square':tileKind==='E'?'End square':'Green square')
    }
    grid.append(el)
  }

  grid.onpointerdown=e=>{
    const t=e.target.closest('.tile');
    if(!t)return;
    const isNewStart=t.dataset.kind==='S'&&visited.length===0;
    const isResume=visited.length>0&&t.dataset.cell===visited.at(-1);
    if(isNewStart||isResume){
      e.preventDefault();
      grid.setPointerCapture(e.pointerId);
      const cell=isNewStart?startCell:level.cells.find(c=>key(c.r,c.c)===t.dataset.cell);
      begin(cell,e)
    }
  };
  grid.onpointermove=e=>{
    if(active){
      const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-cell]');
      if(target)hit(target,e)
    }
  };
  grid.onpointerup=e=>{
    if(grid.hasPointerCapture(e.pointerId))grid.releasePointerCapture(e.pointerId);
    if(!active)return;
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-cell]');
    if(target)hit(target,e);
    if(active){
      emit('path_lifted',{visited_count:visited.length,complete:false});
      active=false;
      $('#hint').textContent='Path paused. Touch the last square to continue, or use Undo, Redo, or Reset.'
    }
  };

  emit('level_started',{tile_count:targetCount(level),rows:level.height,columns:level.width,level_elapsed_before_ms:Math.round(levelElapsedMs),stage_elapsed_ms:Math.round(stageElapsedMs),first_five_elapsed_ms:Math.round(firstFiveElapsedMs),time_limit_ms:stageLimitMs(),shared_first_five_limit:stageMainIndex<5});
  levelRendered=true;
  lastTick=now();
  if(showBonusIntro){
    const intro=$('#bonusIntro'),shownLevel=levelIndex;
    intro.classList.remove('hidden');
    scheduleTransition('bonus-intro',()=>{if(levelIndex===shownLevel&&activeLevels[levelIndex]?.bonus)intro.classList.add('hidden');bonusIntroHandle=null},5000)
  }
  updateTimer()
}

function targetCount(level){return level.cells.filter(c=>c.kind==='S'||c.kind==='#'||c.kind==='E').length}
function fitGrid(level=activeLevels[levelIndex],bounds=null){if(!level)return;const playable=level.cells.filter(c=>c.kind==='S'||c.kind==='#'||c.kind==='E'),box=bounds||{minR:Math.min(...playable.map(c=>c.r)),maxR:Math.max(...playable.map(c=>c.r)),minC:Math.min(...playable.map(c=>c.c)),maxC:Math.max(...playable.map(c=>c.c))};const columns=box.width||box.maxC-box.minC+1,rows=box.height||box.maxR-box.minR+1,gap=parseFloat(getComputedStyle($('#grid')).gap)||0,availableWidth=Math.max(120,game.clientWidth-32-gap*(columns-1)),availableHeight=Math.max(120,innerHeight-340-gap*(rows-1)),unit=Math.min(availableWidth/columns,availableHeight/rows,520/columns);$('#grid').style.width=`${unit*columns+gap*(columns-1)}px`;$('#grid').style.height=`${unit*rows+gap*(rows-1)}px`}
function begin(cell,e){if(active)return;active=true;if(!visited.length){attempt++;pianoTone(0);visited=[key(cell.r,cell.c)];if(dailyState)dailyState.attempts_by_puzzle[activeLevels[levelIndex].id]=attempt;emit('attempt_started',{attempt,from_cell:{row:cell.r,column:cell.c},pointer_type:e.pointerType||'touch'})}else emit('path_resumed',{attempt,from_cell:{row:cell.r,column:cell.c},pointer_type:e.pointerType||'touch'});paint()}
function hit(el,e){if(!active)return;const [r,c]=el.dataset.cell.split(',').map(Number),id=key(r,c),last=visited.at(-1),[lr,lc]=last.split(',').map(Number);if(id===last)return;if(Math.abs(r-lr)+Math.abs(c-lc)!==1){emit('invalid_move',{attempt,from_cell:last,to_cell:id,reason:'non_adjacent',pointer_type:e.pointerType||'touch'});return}if(el.classList.contains('block')||el.classList.contains('hole')){emit('invalid_move',{attempt,from_cell:last,to_cell:id,reason:el.classList.contains('block')?'blocked_square':'empty_space',pointer_type:e.pointerType||'touch'});return}if(visited.length>1&&id===visited.at(-2)){const removed=visited.pop();redoStack.push(removed);emit('path_undo',{attempt,removed_cell:removed,back_to:visited.at(-1),method:'drag_backward'});pianoTone(visited.length-1);paint();$('#hint').textContent='Moved back one square. Keep tracing forward or use Redo.';return}if(visited.includes(id)){emit('invalid_move',{attempt,from_cell:last,to_cell:id,reason:'revisited_square',pointer_type:e.pointerType||'touch'});return}const level=activeLevels[levelIndex],isEnd=el.dataset.kind==='E';if(isEnd&&visited.length!==targetCount(level)-1){emit('invalid_move',{attempt,from_cell:last,to_cell:id,reason:'end_before_all_tiles',pointer_type:e.pointerType||'touch'});active=false;$('#hint').textContent='Visit every green square before finishing at E. Reset and try again.';return}visited.push(id);redoStack=[];pianoTone(visited.length-1);el.classList.add('visited','current');const count=targetCount(level);$('#progress').textContent=`${visited.length} / ${count}`;emit('tile_entered',{attempt,cell:{row:r,column:c},pointer_type:e.pointerType||'touch'});if(visited.length===count)completeLevel()}
function moveAfterCompleted(level){if(level.bonus){const next=levelBudget()>0?nextUnusedBonusIndex():-1;if(next>=0){levelIndex=next;levelElapsedMs=0;if(dailyState){dailyState.next_level=levelIndex;dailyState.results=results;persistState()}render()}else advanceToNextMain(stageMainIndex);return}const continueMain=()=>{if(mode==='test'){if(levelIndex<4){levelIndex++;levelElapsedMs=0;render()}else advanceToNextMain(levelIndex);return}if(levelIndex<4){levelIndex++;levelElapsedMs=0;if(dailyState){dailyState.next_level=levelIndex;dailyState.results=results;persistState()}render();return}startBonusOrAdvance(levelIndex)};if(levelIndex===4||levelIndex>=5)showMissionReward(true,stageMainIndex,continueMain,true);else continueMain()}
function showLevelCompletion(level){clearBonusIntro();completionTransitionActive=true;levelRendered=true;const intro=$('#bonusIntro'),copy=intro.querySelector('.bonus-intro-copy');copy.querySelector('strong').textContent='WELL DONE!!';copy.querySelector('span').textContent=level.bonus?(levelBudget()>0&&nextUnusedBonusIndex()>=0?'MORE EXTRA CHALLENGES':'EXTRA CHALLENGE COMPLETE'):levelIndex===4?'MISSION 1 COMPLETE':'LEVEL COMPLETE';intro.classList.remove('hidden');const completedAt=levelIndex;scheduleTransition('completion',()=>{if(levelIndex!==completedAt)return;intro.classList.add('hidden');bonusIntroHandle=null;completionTransitionActive=false;levelRendered=false;moveAfterCompleted(level)},5000)}
function completeLevel(){active=false;levelRendered=false;magicalSuccess();const level=activeLevels[levelIndex],score=Math.max(0,1000-(attempt-1)*100),duration=Math.round(levelElapsedMs),timeLimit=stageLimitMs();emit('level_completed',{attempt,score,level_elapsed_ms:duration,stage_elapsed_ms:Math.round(stageElapsedMs),time_limit_ms:timeLimit,path:visited.map(x=>x.split(',').map(Number)),bonus:!!level.bonus,puzzle_id:level.id});results.push({session_id:session,visit_number:mode==='daily'?dailyState.visit_count:1,level:level.bonus?`extra-${level.bonusIndex}`:`${LEVELS.indexOf(level)+1}`,puzzle_id:level.id,level_type:level.bonus?'bonus':'main',attempts:attempt,score,level_time_ms:duration,stage_elapsed_ms:Math.round(stageElapsedMs),time_limit_ms:timeLimit,completed:true});if(!level.bonus&&levelIndex>=5)stageMainIndex=levelIndex;if(levelIndex===4&&!level.bonus)stageMainIndex=4;if(dailyState){dailyState.results=results;persistState()}saveToResearcherDb('in_progress');showLevelCompletion(level)}
function paint(){$$('.tile').forEach(el=>{el.classList.toggle('visited',visited.includes(el.dataset.cell));el.classList.toggle('current',el.dataset.cell===visited.at(-1))});$('#progress').textContent=activeLevels[levelIndex]?`${visited.length} / ${targetCount(activeLevels[levelIndex])}`:'';$('#undo').disabled=visited.length<=1;$('#redo').disabled=!redoStack.length}
function undo(){active=false;if(visited.length<=1)return;const removed=visited.pop();redoStack.push(removed);emit('path_undo',{attempt,removed_cell:removed,back_to:visited.at(-1),method:'button'});paint();$('#hint').textContent='Stepped back one square. Continue from the current square, or Redo.'}
function redo(){active=false;if(!redoStack.length)return;const id=redoStack.at(-1);if(visited.includes(id))return;const [r,c]=id.split(',').map(Number),last=visited.at(-1),[lr,lc]=last.split(',').map(Number);if(Math.abs(r-lr)+Math.abs(c-lc)!==1)return;redoStack.pop();visited.push(id);pianoTone(visited.length-1);emit('path_redo',{attempt,cell:id});paint();$('#hint').textContent='Step restored. Continue from the current square.';if(visited.length===targetCount(activeLevels[levelIndex]))completeLevel()}
function reset(){if(active)emit('path_cancelled',{attempt,visited_count:visited.length});active=false;visited=[];redoStack=[];paint();emit('attempt_reset',{attempt});$('#hint').textContent='Path cleared. Start again at S.'}
function recordTimeout(level,skipped=false){const elapsed=skipped?0:Math.round(levelElapsedMs),timeLimit=stageLimitMs(stageMainIndex);emit(skipped?'level_skipped':'level_time_expired',{level_id:level.id,level:level.bonus?`extra-${level.bonusIndex}`:`${LEVELS.indexOf(level)+1}`,level_type:level.bonus?'bonus':'main',puzzle_name:level.name||null,time_limit_ms:timeLimit,level_elapsed_ms:elapsed,stage_elapsed_ms:Math.round(stageElapsedMs),skipped,reason:skipped?'shared_first_five_time_expired':'stage_time_limit'});results.push({session_id:session,visit_number:mode==='daily'?dailyState.visit_count:1,level:level.bonus?`extra-${level.bonusIndex}`:`${LEVELS.indexOf(level)+1}`,puzzle_id:level.id,level_type:level.bonus?'bonus':'main',attempts:dailyState?(dailyState.attempts_by_puzzle?.[level.id]||0):attempt,score:0,level_time_ms:elapsed,stage_elapsed_ms:Math.round(stageElapsedMs),time_limit_ms:timeLimit,completed:false,timed_out:true,skipped});if(dailyState){dailyState.results=results;persistState()}}
function advanceOnTimeout(){levelRendered=false;const level=activeLevels[levelIndex];if(!level)return;if(active){emit('path_cancelled',{attempt,visited_count:visited.length,reason:'stage_time_limit'});active=false}recordTimeout(level,false);if(stageMainIndex<5){if(!level.bonus){for(let i=levelIndex+1;i<5;i++)recordTimeout(LEVELS[i],true)}firstFiveElapsedMs=LEVEL_BLOCK_MS;stageMainIndex=4;advanceToNextMain(4)}else advanceToNextMain(stageMainIndex)}
function showPostSurvey(preview=false){surveyPreviewMode=preview;game.classList.add('hidden');setup.classList.add('hidden');finish.classList.add('hidden');$('#postSurvey').classList.remove('hidden');$('#postSurveyForm').reset();$('#postSurveyEyebrow').textContent=preview?'RESEARCHER PREVIEW · NOT RECORDED':'EXPERIMENT 1 · FINAL QUESTIONS';$('#postSurveyTitle').textContent=preview?'End survey preview':'About the game background';$('#postSurveyIntro').textContent=preview?'These are the three questions shown to participants after Experiment 1. Preview answers are not saved.':'Please answer these questions about the background you saw while playing.';$('#submitSurveyButton').classList.toggle('hidden',preview);$('#closeSurveyPreview').classList.toggle('hidden',!preview);if(preview){$('#researcherToolsPanel').classList.add('hidden');$('#researcherToolsToggle').setAttribute('aria-expanded','false')}}
function closeSurveyPreview(){if(!surveyPreviewMode)return;surveyPreviewMode=false;$('#postSurvey').classList.add('hidden');game.classList.remove('hidden');$('#postSurveyEyebrow').textContent='EXPERIMENT 1 · FINAL QUESTIONS';$('#postSurveyTitle').textContent='About the game background';$('#postSurveyIntro').textContent='Please answer these questions about the background you saw while playing.';$('#submitSurveyButton').classList.remove('hidden');$('#closeSurveyPreview').classList.add('hidden');lastTick=now()}
function finishStudy(){
  if(paused && pauseStartedAt){
    totalPausedMs += Math.max(0, now() - pauseStartedAt);
    pauseStartedAt = null;
  }
  paused=false;resumeTransitions();$('#pauseScreen').classList.add('hidden');$('#pauseGame').classList.add('hidden');clearInterval(timerHandle);clearBonusIntro();
  if(mode==='all'&&!postSurveyAnswers){showPostSurvey();return}
  if(dailyState){
    dailyState.status=dayNumber<DAYS?'completed_early':dayNumber===DAYS?'completed_in_window':'completed_after_window';
    dailyState.ended_on_utc=todayKey;
    emit('study_completed',{completion_status:dailyState.status,day_number:dayNumber,total_active_ms:Math.round(totalActiveMs),total_paused_ms:Math.round(totalPausedMs)});
    persistState();
    saveToResearcherDb(dailyState.status);
    showNotice('Study stage complete',`All available levels have been reached. Visible play: ${format(totalActiveMs)} across ${dailyState.days_played||0} days.`,dailyState.status==='completed_early'?'COMPLETED EARLY':dailyState.status==='completed_after_window'?'COMPLETED AFTER WINDOW':'STUDY COMPLETE');
  }else{
    emit('session_completed',{duration_ms:Math.round(totalActiveMs),total_paused_ms:Math.round(totalPausedMs),levels_reached:levelIndex,bonus_paths_completed:results.filter(r=>r.level_type==='bonus').length});
    saveToResearcherDb('completed');
    showNotice('Game complete',`You reached the end of the available levels. Visible play: ${format(totalActiveMs)}.`);
  }
}
function pauseGame(){
  if(paused||$('#pauseGame').classList.contains('hidden'))return;
  if(active){active=false;if(sessionStartedAt)emit('path_lifted',{attempt,visited_count:visited.length,reason:'game_paused'})}
  paused=true;
  pauseStartedAt=now();
  pauseTransitions();
  lastTick=now();
  $('#pauseScreen').classList.remove('hidden');
  if(sessionStartedAt)emit('game_paused',{level_elapsed_ms:Math.round(levelElapsedMs),stage_elapsed_ms:Math.round(stageElapsedMs),total_paused_ms:Math.round(totalPausedMs)});
}
function resumeGame(){
  if(!paused)return;
  const pauseDuration=pauseStartedAt?Math.max(0,now()-pauseStartedAt):0;
  totalPausedMs+=pauseDuration;
  pauseStartedAt=null;
  paused=false;
  resumeTransitions();
  lastTick=now();
  $('#pauseScreen').classList.add('hidden');
  saveToResearcherDb('in_progress');
  if(sessionStartedAt)emit('game_resumed',{level_elapsed_ms:Math.round(levelElapsedMs),stage_elapsed_ms:Math.round(stageElapsedMs),pause_duration_ms:Math.round(pauseDuration),total_paused_ms:Math.round(totalPausedMs)});
}
function exitGame(){
  if(paused && pauseStartedAt){
    totalPausedMs += Math.max(0, now() - pauseStartedAt);
    pauseStartedAt = null;
  }
  if(sessionStartedAt) saveToResearcherDb(mode === 'daily' ? 'paused_daily' : 'abandoned');
  if(sessionStartedAt&&mode==='daily'){paused=false;resumeTransitions();$('#pauseScreen').classList.add('hidden');$('#pauseGame').classList.add('hidden');pauseDaily();return}
  clearBonusIntro();paused=false;resumeTransitions();$('#pauseScreen').classList.add('hidden');$('#pauseGame').classList.add('hidden');$('#conditionSlides').classList.add('hidden');$('#conditionSlides').classList.remove('level-story-overlay');$('#guideSlides').classList.add('hidden');$('#practiceScreen').classList.add('hidden');$('#pauseIntro').classList.add('hidden');$('#practiceDecision').classList.add('hidden');if(sessionStartedAt)emit('session_abandoned');clearInterval(timerHandle);game.classList.add('hidden');setup.classList.remove('hidden');
}
function pauseDaily(){active=false;levelRendered=false;clearInterval(timerHandle);clearBonusIntro();emit('daily_session_paused',{daily_active_ms:Math.round(dailyUsedMs),day_number:dayNumber,current_level:levelIndex+1,level_elapsed_ms:Math.round(levelElapsedMs),first_five_elapsed_ms:Math.round(firstFiveElapsedMs),total_paused_ms:Math.round(totalPausedMs)});persistState();setup.classList.remove('hidden');game.classList.add('hidden')}
function download(){const payload=mode==='daily'?dailyState:{schema_version:'0.5-prototype',study_mode:mode,session_id:session,participant_code:participant||null,participant_number:participant||null,session_started_at:localTimeRecord(sessionStartedAt||new Date()),level_time_limit_ms:stageLimitMs(),stage_time_limit_schedule_ms:stageTimeLimitSchedule(),first_five_elapsed_ms:Math.round(firstFiveElapsedMs),level_elapsed_ms:Math.round(levelElapsedMs),total_paused_ms:Math.round(totalPausedMs),consent_record:{consent_version:'participant-info-consent-v2-draft',consent_confirmed:$('#consent').checked,consent_confirmed_at:consentTimestamp},condition,path_condition:condition,story_condition:storyCondition,condition_assignment:{path_condition:condition,story_condition:storyCondition,group_id:`path-${condition}__story-${storyCondition}`,source:researcherControlsEnabled?'researcher_selector':'participant_configuration'},level_results:results,stage_results:stageDurations,post_experiment_survey:postSurveyAnswers,events,total_active_ms:Math.round(totalActiveMs)};const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`canopy-${mode}-${participant||'study'}-${session||Date.now()}.json`;a.click();URL.revokeObjectURL(a.href)}
function $$ (s){return [...document.querySelectorAll(s)]}
function updateConditionLabel(){const tag=$('#conditionTag');tag.textContent=condition==='green'?'Green environment':'City environment';tag.disabled=!researcherControlsEnabled}
function switchCondition(){if(!researcherControlsEnabled||!condition)return;const previous=condition;condition=condition==='green'?'nongreen':'green';$('#conditionGroup').value=studyGroupId();updateConditionLabel();const scene=applyScene(activeLevels[levelIndex]);$('#sceneTag').textContent=`Matched scene ${scene.pair} · ${condition==='green'?'green':'city'} version`;emit('condition_switched',{previous_condition:previous,new_condition:condition,scene_pair_id:scene.pair,scene_asset_id:scene.path||null});persistState()}
function setResearcherControls(enabled){researcherControlsEnabled=researcherModeAccess&&enabled;game.classList.toggle('participant-view',!researcherControlsEnabled);syncPauseButton();$('#researchModeRow').classList.toggle('hidden',!researcherModeAccess);if(researcherModeAccess)$('#researchMode').value=researcherControlsEnabled?'researcher':'participant';$('#researcherConditionTools').classList.toggle('hidden',!researcherControlsEnabled);$('#researcherDbEntry').classList.toggle('hidden',!researcherControlsEnabled);$('#testModeOption').hidden=!researcherControlsEnabled;$('#researcherToolsToggle').classList.toggle('hidden',!researcherControlsEnabled||game.classList.contains('hidden'));if(!researcherControlsEnabled){$('#researcherToolsPanel').classList.add('hidden');$('#researcherToolsToggle').setAttribute('aria-expanded','false');if($('#studyMode').value==='test')$('#studyMode').value='all'}$('#conditionTag').disabled=!researcherControlsEnabled}
LEVELS.forEach((_,i)=>$('#researcherLevel').add(new Option(`Level ${i+1}`,String(i))));$('#researcherLevel').addEventListener('change',chooseResearcherLevel);
setResearcherControls(researcherControlsEnabled);$('#researchMode').addEventListener('change',()=>setResearcherControls($('#researchMode').value==='researcher'))
function syncParticipantCodeField(){const row=$('#participantCodeRow'),input=$('#participant'),required=$('#studyMode').value!=='all';row.hidden=!required;input.required=required;if(!required)input.value=''}
$('#studyMode').addEventListener('change',syncParticipantCodeField);syncParticipantCodeField();
$('#postSurveyForm').addEventListener('submit',e=>{e.preventDefault();if(surveyPreviewMode){closeSurveyPreview();return}const form=e.currentTarget;if(!form.reportValidity())return;const coverage=form.querySelector('[name="surveyCoverage"]:checked').value,coverageRanges={none:{min:0,max:0,midpoint:0},'10-20':{min:10,max:20,midpoint:15},'30-50':{min:30,max:50,midpoint:40},'60-80':{min:60,max:80,midpoint:70},'90-100':{min:90,max:100,midpoint:95}},range=coverageRanges[coverage];postSurveyAnswers={plants_in_background:form.querySelector('[name="surveyPlants"]:checked').value,greenery_coverage_category:coverage,greenery_coverage_range_percent:[range.min,range.max],greenery_coverage_percent:range.midpoint,background_notice_rating:Number(form.querySelector('[name="surveyNotice"]:checked').value),submitted_at:new Date().toISOString()};events.push({type:'post_experiment_survey',session_id:session,participant_code:participant,condition,study_mode:mode,client_time:postSurveyAnswers.submitted_at,active_elapsed_ms:Math.round(totalActiveMs),responses:postSurveyAnswers});$('#postSurvey').classList.add('hidden');finishStudy()});$('#closeSurveyPreview').addEventListener('click',closeSurveyPreview);$('#previewSurveyButton').addEventListener('click',()=>{if(researcherControlsEnabled)showPostSurvey(true)});
function showConsent(){consentTimestamp=null;$('#consent').checked=false;$('#consentDecline').checked=false;$('#continueToSetup').disabled=true;$('#consentStatus').textContent='';$('#welcome').classList.add('hidden');$('#consentPage').classList.remove('hidden')}
function showSetup(){if(!$('#consent').checked){$('#consentStatus').textContent=$('#consentDecline').checked?'You have chosen not to take part. No game session will start.':'Please select “I agree” before continuing.';return}consentTimestamp=new Date().toISOString();$('#consentStatus').textContent='';$('#consentPage').classList.add('hidden');setup.classList.add('hidden');beginTutorial()}
$('#consent').addEventListener('change',()=>{const agreed=$('#consent').checked;$('#continueToSetup').disabled=!agreed;$('#consentStatus').textContent=agreed?'Thank you. You can continue to the study setup.':''});$('#consentDecline').addEventListener('change',()=>{$('#continueToSetup').disabled=true;consentTimestamp=null;$('#consentStatus').textContent='You have chosen not to take part. No game session will start.'});$('#continueToConsent').addEventListener('click',showConsent);$('#continueToSetup').addEventListener('click',showSetup);$('#backToInfo').addEventListener('click',()=>{$('#consentPage').classList.add('hidden');$('#welcome').classList.remove('hidden');$('#consent').checked=false;$('#consentDecline').checked=false;$('#continueToSetup').disabled=true;consentTimestamp=null});$('#reviewInfo').addEventListener('click',()=>{setup.classList.add('hidden');$('#consentPage').classList.remove('hidden')});
$('#brightnessCheck').addEventListener('change',()=>{$('#brightnessAdvice').textContent=$('#brightnessCheck').value==='no'?'Please open your phone’s display settings and adjust brightness to 60–80%. Return here and select Yes before starting. The game cannot change your phone brightness for you.':'Please keep your phone brightness between 60% and 80% for this visit. This is self-reported; the game cannot verify the setting.'});$('#conditionTag').addEventListener('click',switchCondition);$('#conditionGroup').addEventListener('change',()=>{[condition,storyCondition]=$('#conditionGroup').value.split('-')});$('#researcherToolsToggle').addEventListener('click',()=>{const panel=$('#researcherToolsPanel'),open=panel.classList.contains('hidden');panel.classList.toggle('hidden',!open);$('#researcherToolsToggle').setAttribute('aria-expanded',String(open))});$('#start').onclick=start;$('#reset').onclick=reset;$('#undo').onclick=undo;$('#redo').onclick=redo;$('#quit').onclick=exitGame;$('#pauseGame').onclick=pauseGame;$('#resumeGame').onclick=resumeGame;$('#pauseExit').onclick=exitGame;$('#download').onclick=download;$('#again').onclick=()=>{finish.classList.add('hidden');setup.classList.remove('hidden')};window.addEventListener('resize',()=>{if(!game.classList.contains('hidden'))fitGrid()});


function beginTutorial(){guideSlideIndex=0;updateGuideSlide();$('#guideSlides').classList.remove('hidden');preloadIntroSlides()}
function startConditionSlideProgress(duration){const progress=$('#conditionSlideProgress'),fill=progress.querySelector('.condition-slide-progress-fill');progress.classList.remove('hidden','running');progress.style.setProperty('--slide-duration',`${duration}ms`);fill.style.animation='none';void fill.offsetWidth;fill.style.animation='';progress.classList.add('running')}
function clearConditionSlideProgress(){const progress=$('#conditionSlideProgress'),fill=progress.querySelector('.condition-slide-progress-fill');progress.classList.remove('running');progress.classList.add('hidden');fill.style.animation='none'}
function beginConditionSlides(selectedGroup){clearTransition('story');conditionSlideHandle=null;clearConditionSlideProgress();conditionSlideIndex=0;conditionSlidePurpose='start-intro';conditionSlideSet=(CONDITION_GUIDE_SLIDES[selectedGroup]||CONDITION_GUIDE_SLIDES['green-green']).slice(0,2);conditionSlideSet.forEach(src=>{const image=new Image();image.src=src});$('#conditionSlides').dataset.condition=selectedGroup;$('#conditionSlides').classList.remove('level-story-overlay');$('#conditionSlides .guide-actions').classList.remove('hidden');updateConditionSlide();$('#setup').classList.add('hidden');$('#conditionSlides').classList.remove('hidden')}
function levelStorySlideNumber(mainIndex){return mainIndex<5?1:mainIndex-3}
function storySlidePath(mainIndex){const group=studyGroupId(),dir=CONDITION_STORY_DIRS[group]||CONDITION_STORY_DIRS['green-green'];return `assets/condition-stories/${dir}/${levelStorySlideNumber(mainIndex)}.gif`}
function beginFirstLevelStorySlides(){clearTransition('story');conditionSlideHandle=null;clearConditionSlideProgress();conditionSlideIndex=0;conditionSlidePurpose='first-level';conditionSlideSet=[storySlidePath(0),PUZZLE_START_SLIDES[studyGroupId()]||PUZZLE_START_SLIDES['green-green']];$('#conditionSlides').dataset.condition=studyGroupId();$('#conditionSlides').classList.add('level-story-overlay');$('#conditionSlides .guide-actions').classList.add('hidden');updateConditionSlide();$('#conditionSlides').classList.remove('hidden');startConditionSlideProgress(10000);scheduleTransition('story',advanceLevelStorySlide,10000)}
function beginLevelStorySlides(level){clearBonusIntro();clearTransition('story');conditionSlideHandle=null;clearConditionSlideProgress();conditionSlideIndex=0;conditionSlidePurpose='level';pendingCompletedLevel=level;conditionSlideSet=[storySlidePath(levelIndex),PUZZLE_START_SLIDES[studyGroupId()]||PUZZLE_START_SLIDES['green-green']];$('#conditionSlides').dataset.condition=studyGroupId();$('#conditionSlides').classList.add('level-story-overlay');$('#conditionSlides .guide-actions').classList.add('hidden');updateConditionSlide();$('#conditionSlides').classList.remove('hidden');startConditionSlideProgress(10000);scheduleTransition('story',advanceLevelStorySlide,10000)}
function advanceLevelStorySlide(){if(!['level','first-level'].includes(conditionSlidePurpose))return;if(conditionSlideIndex<conditionSlideSet.length-1){conditionSlideIndex++;updateConditionSlide();startConditionSlideProgress(5000);scheduleTransition('story',conditionSlidePurpose==='first-level'?finishFirstLevelStorySlides:finishLevelStorySlides,5000);return}if(conditionSlidePurpose==='first-level')finishFirstLevelStorySlides();else finishLevelStorySlides()}
function finishFirstLevelStorySlides(){clearTransition('story');conditionSlideHandle=null;clearConditionSlideProgress();$('#conditionSlides').classList.add('hidden');$('#conditionSlides').classList.remove('level-story-overlay');$('#conditionSlides .guide-actions').classList.remove('hidden');conditionSlidesPassed=true;start()}
function finishLevelStorySlides(){clearTransition('story');conditionSlideHandle=null;clearConditionSlideProgress();$('#conditionSlides').classList.add('hidden');$('#conditionSlides').classList.remove('level-story-overlay');$('#conditionSlides .guide-actions').classList.remove('hidden');pendingCompletedLevel=null;completionTransitionActive=false;levelRendered=false;render()}
function updateConditionSlide(){const set=conditionSlideSet,image=$('#conditionGuideImage');image.src=set[conditionSlideIndex];const storyType=$('#conditionSlides').dataset.condition.split('-')[1];image.alt=`${storyType==='green'?'Green':'City'} story, slide ${conditionSlideIndex+1} of ${set.length}`;$('#conditionSlideCount').textContent=`Slide ${conditionSlideIndex+1} of ${set.length}`;$('#previousConditionSlide').disabled=conditionSlidePurpose!=='start-intro'&&conditionSlideIndex===0;$('#nextConditionSlide').textContent=conditionSlideIndex<set.length-1?'Next':conditionSlidePurpose==='level'?'Next level':conditionSlidePurpose==='start-intro'?'Continue':'Start game'}
function previousConditionSlide(){if(conditionSlidePurpose!=='start-intro')return;slideEffect();if(conditionSlideIndex>0){conditionSlideIndex--;updateConditionSlide();return}$('#conditionSlides').classList.add('hidden');$('#setup').classList.remove('hidden')}
function nextConditionSlide(){if(conditionSlidePurpose!=='start-intro')return;slideEffect();if(conditionSlideIndex<conditionSlideSet.length-1){conditionSlideIndex++;updateConditionSlide();return}beginFirstLevelStorySlides()}
function updateGuideSlide(){const image=$('#guideImage');image.src=GUIDE_SLIDES[guideSlideIndex];$('#slideCount').textContent=`Slide ${guideSlideIndex+1} of ${GUIDE_SLIDES.length}`;$('#nextGuideSlide').textContent=guideSlideIndex===GUIDE_SLIDES.length-1?'Start practice rounds':'Next'}
function previousGuideSlide(){slideEffect();if(guideSlideIndex>0){guideSlideIndex--;updateGuideSlide();return}$('#guideSlides').classList.add('hidden');$('#consentPage').classList.remove('hidden')}
function nextGuideSlide(){slideEffect();if(guideSlideIndex<GUIDE_SLIDES.length-1){guideSlideIndex++;updateGuideSlide();return}$('#guideSlides').classList.add('hidden');practiceIndex=0;renderPractice();$('#practiceScreen').classList.remove('hidden')}
function renderPractice(){clearTransition('practice-success');const level=PRACTICE_LEVELS[practiceIndex],grid=$('#practiceGrid');practiceVisited=[];practiceActive=false;practiceComplete=false;grid.innerHTML='';grid.style.gridTemplateColumns=`repeat(${level.width},minmax(0,1fr))`;$('#practiceCount').textContent=`PRACTICE ${practiceIndex+1} OF ${PRACTICE_LEVELS.length}`;$('#practiceProgress').textContent=`0 / ${level.path.length} squares`;$('#practiceHint').textContent='Touch S and drag through adjacent squares to E.';$('#practiceSuccess').classList.add('hidden');$('#practiceNext').classList.toggle('hidden',practiceIndex!==0);$('#practiceNext').disabled=true;for(let r=0;r<level.height;r++)for(let c=0;c<level.width;c++){const cell=document.createElement('div'),index=level.path.findIndex(([pr,pc])=>pr===r&&pc===c),kind=index===0?'S':index===level.path.length-1?'E':'#';cell.className='practice-tile'+(kind==='S'?' start':'')+(kind==='E'?' end':'');cell.dataset.practiceCell=key(r,c);cell.dataset.kind=kind;cell.textContent=kind==='S'?'S':kind==='E'?'E':'';cell.setAttribute('aria-label',kind==='S'?'Start square':kind==='E'?'End square':'Path square');grid.append(cell)}grid.onpointerdown=e=>{if(practiceComplete)return;const tile=e.target.closest('[data-practice-cell]');if(!tile)return;const id=tile.dataset.practiceCell,isStart=tile.dataset.kind==='S'&&practiceVisited.length===0,isResume=practiceVisited.length>0&&id===practiceVisited.at(-1);if(isStart||isResume){e.preventDefault();grid.setPointerCapture(e.pointerId);practiceActive=true;if(isStart){practiceVisited=[id];pianoTone(0);paintPractice()}}};grid.onpointermove=e=>{if(!practiceActive)return;const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-practice-cell]');if(target)hitPractice(target)};grid.onpointerup=e=>{if(grid.hasPointerCapture(e.pointerId))grid.releasePointerCapture(e.pointerId);if(practiceActive){practiceActive=false;$('#practiceHint').textContent='Path paused. Touch the last square to continue, or Reset to try again.'}};paintPractice()}
function hitPractice(tile){if(!practiceActive||practiceComplete)return;const [r,c]=tile.dataset.practiceCell.split(',').map(Number),id=key(r,c),last=practiceVisited.at(-1),[lr,lc]=last.split(',').map(Number);if(id===last||practiceVisited.includes(id))return;if(Math.abs(r-lr)+Math.abs(c-lc)!==1)return;const level=PRACTICE_LEVELS[practiceIndex],isEnd=tile.dataset.kind==='E';if(isEnd&&practiceVisited.length!==level.path.length-1){practiceActive=false;$('#practiceHint').textContent='Visit every square before finishing at E. Reset and try again.';return}practiceVisited.push(id);pianoTone(practiceVisited.length-1);paintPractice();if(practiceVisited.length===level.path.length&&isEnd){practiceActive=false;practiceComplete=true;magicalSuccess();$('#practiceSuccess').classList.remove('hidden');$('#practiceHint').textContent=`Practice ${practiceIndex+1} complete.`;if(practiceIndex===PRACTICE_LEVELS.length-1){$('#practiceNext').classList.add('hidden');$('#practiceSuccess').classList.add('hidden');$('#practiceScreen').classList.add('hidden');$('#pauseIntro').classList.remove('hidden')}else{$('#practiceNext').disabled=false;scheduleTransition('practice-success',()=>{$('#practiceSuccess').classList.add('hidden')},5000)}}}
function paintPractice(){$$('#practiceGrid .practice-tile').forEach(tile=>{tile.classList.toggle('visited',practiceVisited.includes(tile.dataset.practiceCell));tile.classList.toggle('current',tile.dataset.practiceCell===practiceVisited.at(-1))});$('#practiceProgress').textContent=`${practiceVisited.length} / ${PRACTICE_LEVELS[practiceIndex].path.length} squares`}
function resetPractice(){clearTransition('practice-success');practiceVisited=[];practiceActive=false;practiceComplete=false;$('#practiceSuccess').classList.add('hidden');$('#practiceHint').textContent='Touch S and drag through adjacent squares to E.';$('#practiceNext').classList.toggle('hidden',practiceIndex!==0);$('#practiceNext').disabled=true;paintPractice()}
$('#previousConditionSlide').addEventListener('click',previousConditionSlide);$('#nextConditionSlide').addEventListener('click',nextConditionSlide);$('#previousGuideSlide').addEventListener('click',previousGuideSlide);$('#nextGuideSlide').addEventListener('click',nextGuideSlide);$('#pauseIntroContinue').addEventListener('click',()=>{$('#pauseIntro').classList.add('hidden');$('#practiceDecision').classList.remove('hidden')});$('#practiceAgainChoice').addEventListener('click',()=>{$('#practiceDecision').classList.add('hidden');practiceIndex=0;renderPractice();$('#practiceScreen').classList.remove('hidden')});$('#practiceStartChoice').addEventListener('click',()=>{$('#practiceDecision').classList.add('hidden');setup.classList.remove('hidden')});$('#practiceReset').addEventListener('click',resetPractice);$('#practiceNext').addEventListener('click',()=>{if(!practiceComplete||practiceIndex!==0)return;practiceIndex=1;renderPractice()});

// ==========================================
// RESEARCHER LOCAL DATABASE & EXPORT TOOLS
// ==========================================

const unseenRecordIds = new Set();
const openTimingDropdownIds = new Set();
let lastResearcherDbRaw = localStorage.getItem(RESEARCHER_DB_KEY);
let researcherDbPollHandle = null;

function markUnseenIfNeeded(recordId, updatedAt, previousItem = null) {
  const dbVisible = !$('#researcherDatabase')?.classList.contains('hidden');
  const changed = !previousItem || previousItem.updated_at !== updatedAt;
  if (!dbVisible && changed) {
    unseenRecordIds.add(recordId);
  }
}

function syncResearcherDbFromStorage() {
  const raw = localStorage.getItem(RESEARCHER_DB_KEY);
  if (raw === lastResearcherDbRaw) return;

  let prevList = [];
  let nextList = [];
  try { prevList = lastResearcherDbRaw ? JSON.parse(lastResearcherDbRaw) : []; } catch { prevList = []; }
  try { nextList = raw ? JSON.parse(raw) : []; } catch { nextList = []; }

  const prevById = new Map(prevList.map(item => [item.record_id, item]));
  for (const item of nextList) {
    markUnseenIfNeeded(item.record_id, item.updated_at, prevById.get(item.record_id));
  }

  lastResearcherDbRaw = raw;
  if (!$('#researcherDatabase')?.classList.contains('hidden')) {
    renderResearcherDbTable();
  }
}

function startResearcherDbAutoRefresh() {
  if (researcherDbPollHandle) return;
  researcherDbPollHandle = setInterval(syncResearcherDbFromStorage, 1500);
  window.addEventListener('storage', e => {
    if (e.key === RESEARCHER_DB_KEY) syncResearcherDbFromStorage();
  });
}

startResearcherDbAutoRefresh();

function getResearcherDb() {
  try {
    const raw = localStorage.getItem(RESEARCHER_DB_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function setResearcherDb(records) {
  localStorage.setItem(RESEARCHER_DB_KEY, JSON.stringify(records));
  lastResearcherDbRaw = localStorage.getItem(RESEARCHER_DB_KEY);
}

function buildParticipantSummaryEntry(statusOverride = null) {
  const completedCount = results.filter(r => r.completed && r.level_type === 'main').length;
  const totalScore = results.reduce((sum, r) => sum + (Number(r.score) || 0), 0);
  const currentPause = totalPausedMs + (paused && pauseStartedAt ? Math.max(0, now() - pauseStartedAt) : 0);

  if (dailyState) {
    dailyState.total_paused_ms = Math.round(currentPause);
  }

  const recordId = mode === 'daily' ? `daily-${participant}` : `session-${session || participant}`;
  return {
    record_id: recordId,
    participant_code: participant,
    study_mode: mode === 'daily' ? 'Experiment 2' : mode === 'test' ? 'Test' : 'Experiment 1',
    condition: `${condition || 'green'}-${storyCondition || 'green'}`,
    total_score: totalScore,
    levels_completed: `${completedCount} / ${LEVELS.length}`,
    status: statusOverride || (dailyState?.status || 'in_progress'),
    pause_time_ms: Math.round(currentPause),
    pause_time_formatted: format(currentPause),
    active_time_ms: Math.round(totalActiveMs),
    active_time_formatted: format(totalActiveMs),
    updated_at: new Date().toLocaleString()
  };
}

function saveToResearcherDb(statusOverride = null) {
  if (!participant) return;
  const db = getResearcherDb();
  const entry = buildParticipantSummaryEntry(statusOverride);

  const existingIndex = db.findIndex(item => item.record_id === entry.record_id);
  const previousItem = existingIndex >= 0 ? db[existingIndex] : null;
  if (existingIndex >= 0) db[existingIndex] = entry;
  else db.unshift(entry);

  markUnseenIfNeeded(entry.record_id, entry.updated_at, previousItem);
  setResearcherDb(db);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderResearcherDbTable() {
  const tbody = $('#researcherResultsBody');
  const records = getResearcherDb();
  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="padding:14px;text-align:center;color:#5c6b63;">No participant records saved yet.</td></tr>';
    return;
  }
  tbody.innerHTML = records.map(r => {
    const isNew = unseenRecordIds.has(r.record_id);
    const isOpen = openTimingDropdownIds.has(r.record_id);
    const badge = isNew
      ? '<span style="display:inline-block;margin-left:6px;padding:2px 7px;border-radius:999px;background:#15803d;color:#ffffff;font-size:0.7rem;font-weight:700;letter-spacing:0.04em;">NEW</span>'
      : '';
    return `
    <tr data-record-id="${escapeHtml(r.record_id)}">
      <td style="padding:10px 12px;border-bottom:1px solid #e1e6e2;font-weight:700;">${escapeHtml(r.participant_code)}${badge}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e1e6e2;">${escapeHtml(r.study_mode)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e1e6e2;">${escapeHtml(r.condition)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e1e6e2;">Score: <b>${r.total_score}</b> (${escapeHtml(r.levels_completed)} · ${escapeHtml(r.status)})</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e1e6e2;">
        <details class="timing-dropdown" data-record-id="${escapeHtml(r.record_id)}"${isOpen ? ' open' : ''}>
          <summary style="cursor:pointer;font-variant-numeric:tabular-nums;white-space:nowrap;">Timing details</summary>
          <div style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#f4f7f5;font-size:0.78rem;color:#17241e;font-variant-numeric:tabular-nums;line-height:1.45;">
            <div>Pause Time: <b>${escapeHtml(r.pause_time_formatted)}</b></div>
            <div>Active Play: <b>${escapeHtml(r.active_time_formatted)}</b></div>
          </div>
        </details>
      </td>
      <td style="padding:10px 12px;border-bottom:1px solid #e1e6e2;font-size:0.78rem;color:#5c6b63;">${escapeHtml(r.updated_at)}</td>
    </tr>
  `;
  }).join('');
}

$('#researcherResultsBody')?.addEventListener('toggle', e => {
  const details = e.target.closest('details.timing-dropdown');
  if (!details) return;
  const id = details.dataset.recordId;
  if (!id) return;
  if (details.open) openTimingDropdownIds.add(id);
  else openTimingDropdownIds.delete(id);
}, true);

function openResearcherDatabase(fromScreen = 'setup') {
  if (!researcherControlsEnabled) return;
  dbReturnScreen = fromScreen;
  if (fromScreen === 'game' && !paused) pauseGame();
  saveToResearcherDb();
  renderResearcherDbTable();
  setup.classList.add('hidden');
  game.classList.add('hidden');
  finish.classList.add('hidden');
  $('#researcherToolsPanel').classList.add('hidden');
  $('#researcherDatabase').classList.remove('hidden');
}

function closeResearcherDatabase() {
  unseenRecordIds.clear();
  openTimingDropdownIds.clear();
  $('#researcherDatabase').classList.add('hidden');
  if (dbReturnScreen === 'game') {
    game.classList.remove('hidden');
  } else {
    setup.classList.remove('hidden');
  }
}

function buildExportTableHtml() {
  const records = getResearcherDb();
  const rows = records.map(r => `
    <tr>
      <td>${escapeHtml(r.participant_code)}</td>
      <td>${escapeHtml(r.study_mode)}</td>
      <td>${escapeHtml(r.condition)}</td>
      <td>${r.total_score}</td>
      <td>${escapeHtml(r.levels_completed)}</td>
      <td>${escapeHtml(r.status)}</td>
      <td>${escapeHtml(r.pause_time_formatted)}</td>
      <td>${escapeHtml(r.active_time_formatted)}</td>
      <td>${escapeHtml(r.updated_at)}</td>
    </tr>
  `).join('');

  return `
    <table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:11pt;">
      <thead>
        <tr style="background:#e8ebef;font-weight:bold;">
          <th>Participant Code</th>
          <th>Experiment Mode</th>
          <th>Condition</th>
          <th>Total Score</th>
          <th>Levels Completed</th>
          <th>Status</th>
          <th>Pause Time</th>
          <th>Active Play Time</th>
          <th>Last Updated</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function exportResearcherWord() {
  const records = getResearcherDb();
  if (!records.length) { alert('No records in the local database to export.'); return; }
  const docHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head><meta charset="utf-8"><title>Canopy Paths Results</title></head>
    <body>
      <h2>Canopy Paths — Participant Results Summary</h2>
      <p>Exported on: ${escapeHtml(new Date().toLocaleString())}</p>
      ${buildExportTableHtml()}
    </body></html>
  `;
  const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `canopy-results-${dateKey()}.doc`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function csvCell(value) {
  const text = String(value ?? '').replace(/"/g, '""');
  return `"${text}"`;
}

function exportResearcherExcel() {
  const records = getResearcherDb();
  if (!records.length) { alert('No records in the local database to export.'); return; }
  const headers = [
    'Participant Code',
    'Experiment Mode',
    'Condition',
    'Total Score',
    'Levels Completed',
    'Status',
    'Pause Time',
    'Active Play Time',
    'Last Updated'
  ];
  const rows = records.map(r => [
    r.participant_code,
    r.study_mode,
    r.condition,
    r.total_score,
    r.levels_completed,
    r.status,
    r.pause_time_formatted,
    r.active_time_formatted,
    r.updated_at
  ].map(csvCell).join(','));
  const csvContent = [headers.map(csvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob(['\ufeff', csvContent], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `canopy-results-${dateKey()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function padCell(value, width) {
  const str = String(value ?? '');
  if (str.length >= width) return str.slice(0, Math.max(0, width - 1)) + '…';
  return str + ' '.repeat(width - str.length);
}

function buildPlainTextBoxTable(records) {
  const cols = [
    { label: 'Code', width: 11, get: r => r.participant_code },
    { label: 'Mode', width: 12, get: r => r.study_mode },
    { label: 'Condition', width: 15, get: r => r.condition },
    { label: 'Score', width: 7,  get: r => r.total_score },
    { label: 'Levels', width: 8, get: r => r.levels_completed },
    { label: 'Status', width: 12, get: r => r.status },
    { label: 'Pause', width: 7,  get: r => r.pause_time_formatted },
    { label: 'Active', width: 7, get: r => r.active_time_formatted }
  ];

  const line = (left, mid, right, fill = '─') =>
    left + cols.map(c => fill.repeat(c.width + 2)).join(mid) + right;

  const formatRow = cells =>
    '│ ' + cells.map((val, i) => padCell(val, cols[i].width)).join(' │ ') + ' │';

  const top = line('┌', '┬', '┐');
  const sep = line('├', '┼', '┤');
  const bot = line('└', '┴', '┘');

  const headerRow = formatRow(cols.map(c => c.label));
  const dataRows = records.map(r => formatRow(cols.map(c => c.get(r))));

  return [top, headerRow, sep, ...dataRows, bot].join('\n');
}

function downloadTableImagePng(records) {
  const filename = `canopy-results-${dateKey()}.png`;
  const headers = ['Code', 'Mode', 'Condition', 'Score', 'Levels', 'Status', 'Pause', 'Active', 'Date'];
  const rows = records.map(r => [
    r.participant_code,
    r.study_mode,
    r.condition,
    String(r.total_score),
    r.levels_completed,
    r.status,
    r.pause_time_formatted,
    r.active_time_formatted,
    r.updated_at
  ]);

  const colWidths = [130, 115, 145, 80, 95, 125, 85, 85, 175];
  const rowHeight = 34;
  const padX = 16;
  const padY = 16;
  const totalWidth = colWidths.reduce((a, b) => a + b, 0) + padX * 2;
  const totalHeight = (rows.length + 1) * rowHeight + padY * 2 + 36;

  const canvas = document.createElement('canvas');
  canvas.width = totalWidth;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, totalWidth, totalHeight);

  ctx.fillStyle = '#17241e';
  ctx.font = 'bold 16px Arial, sans-serif';
  ctx.fillText(`Canopy Paths Results (${dateKey()})`, padX, padY + 18);

  const startY = padY + 34;

  ctx.fillStyle = '#e8ebef';
  ctx.fillRect(padX, startY, totalWidth - padX * 2, rowHeight);

  const drawGridRow = (cells, y, isHeader = false) => {
    let x = padX;
    ctx.font = isHeader ? 'bold 13px Arial, sans-serif' : '13px Arial, sans-serif';
    cells.forEach((text, i) => {
      const w = colWidths[i];
      ctx.strokeStyle = '#ccd6ce';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, rowHeight);

      ctx.fillStyle = '#17241e';
      ctx.fillText(String(text ?? ''), x + 8, y + 22);
      x += w;
    });
  };

  drawGridRow(headers, startY, true);
  rows.forEach((cells, idx) => {
    drawGridRow(cells, startY + (idx + 1) * rowHeight, false);
  });

  canvas.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }, 'image/png');

  return filename;
}

function sendResearcherEmail() {
  const records = getResearcherDb();
  if (!records.length) {
    alert('No records in the local database to send.');
    return;
  }

  const email = $('#researcherEmailInput').value.trim();
  const formatChoice = $('#emailFormatSelect')?.value || 'table-text';
  const subject = encodeURIComponent(`Canopy Paths Study Results (${dateKey()})`);

  if (formatChoice === 'table-image') {
    const pngName = downloadTableImagePng(records);
    const bodyLines = [
      'Canopy Paths — Participant Results Summary',
      `Exported: ${new Date().toLocaleString()}`,
      '',
      `A table image (${pngName}) has been downloaded to your device. Please attach it to this email.`
    ];
    const body = encodeURIComponent(bodyLines.join('\n'));
    window.location.href = `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${body}`;
    return;
  }

  const tableText = buildPlainTextBoxTable(records);
  const bodyLines = [
    'Canopy Paths — Participant Results Summary',
    `Exported: ${new Date().toLocaleString()}`,
    '',
    tableText,
    '',
    'Updated timestamps:',
    ...records.map(r => `- ${r.participant_code}: ${r.updated_at}`)
  ];
  const body = encodeURIComponent(bodyLines.join('\n'));
  window.location.href = `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${body}`;
}

$('#openResearcherDbFromSetup')?.addEventListener('click', () => openResearcherDatabase('setup'));
$('#openResearcherDbFromGame')?.addEventListener('click', () => openResearcherDatabase('game'));
$('#closeResearcherDb')?.addEventListener('click', closeResearcherDatabase);
$('#exportWordBtn')?.addEventListener('click', exportResearcherWord);
$('#exportExcelBtn')?.addEventListener('click', exportResearcherExcel);
$('#emailDataBtn')?.addEventListener('click', sendResearcherEmail);
$('#clearResearcherDbBtn')?.addEventListener('click', () => {
  if (confirm('Delete all locally stored participant results in this browser?')) {
    unseenRecordIds.clear();
    openTimingDropdownIds.clear();
    localStorage.removeItem(RESEARCHER_DB_KEY);
    lastResearcherDbRaw = null;
    renderResearcherDbTable();
  }
});
