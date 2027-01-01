package com.openreader.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

@UnstableApi
public class ReaderPlaybackService extends MediaSessionService {
    public static final String ACTION_START="com.openreader.app.START_READING";
    public static final String PREFS="openreader_playback";
    static ReaderPlaybackService instance;
    private static final int NOTIFICATION_ID=1001, LOOK_AHEAD=3;
    private final Handler main=new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private MediaSession session;
    private TextToSpeech tts;
    private boolean ttsReady,ttsFailed,active,wantsPlay,resetting,ended,generating;
    private JSONArray chunks=new JSONArray();
    private String bookId="",title="OpenReader",voiceId="",error="",generation="";
    private float speed=1f,pitch=1f;
    private boolean offlineOnly=true;
    private int current=0,nextGenerate=0;
    private File audioDir;
    private PowerManager.WakeLock synthesisWake;
    private final Runnable sleepAction=()->{if(active)command("pause");};
    private final Runnable synthTimeout=()->{if(active&&generating)fail("Voice synthesis timed out. Try another installed offline voice.");};

    @Override public void onCreate(){
        super.onCreate();
        instance=this;
        player=new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(),true);
        player.setHandleAudioBecomingNoisy(true);
        player.setWakeMode(C.WAKE_MODE_LOCAL);
        Intent launch=new Intent(this,MainActivity.class);
        PendingIntent pi=PendingIntent.getActivity(this,0,launch,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        session=new MediaSession.Builder(this,player).setSessionActivity(pi).build();
        addSession(session);
        cleanDir(new File(getCacheDir(),"reader-audio"));
        player.addListener(new Player.Listener(){
            @Override public void onMediaItemTransition(@Nullable MediaItem item,int reason){
                if(!active||resetting||item==null)return;
                try{current=Integer.parseInt(item.mediaId);}catch(NumberFormatException ignored){}
                publish();
                main.post(()->{if(active){trimOld();fill();}});
            }
            @Override public void onPlayWhenReadyChanged(boolean play,int reason){
                if(active&&!resetting){wantsPlay=play;publish();if(play)fill();}
            }
            @Override public void onPlaybackStateChanged(int state){
                if(!active||resetting)return;
                if(state==Player.STATE_ENDED){
                    if(current>=chunks.length()-1&&!generating&&nextGenerate>=chunks.length()){
                        ended=true;finish("");
                    }else fill();
                }
                publish();
            }
            @Override public void onPlayerError(@NonNull PlaybackException e){if(active)fail("Audio playback failed: "+e.getErrorCodeName());}
        });
        PowerManager power=(PowerManager)getSystemService(POWER_SERVICE);
        synthesisWake=power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"OpenReader:tts");
        synthesisWake.setReferenceCounted(false);
        tts=new TextToSpeech(getApplicationContext(),status->main.post(()->{
            ttsReady=status==TextToSpeech.SUCCESS;ttsFailed=!ttsReady;
            if(!ttsReady){if(active)fail("Android text-to-speech initialization failed.");return;}
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){
                @Override public void onStart(String id){}
                @Override public void onDone(String id){main.post(()->generated(id));}
                @Override public void onError(String id){main.post(()->generationError(id));}
                @Override public void onError(String id,int code){main.post(()->generationError(id));}
            });
            if(active)configureVoice();
        }),"com.google.android.tts");
    }

    @Nullable @Override public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo){return session;}
    boolean isActive(){return active;}
    @Override public int onStartCommand(@Nullable Intent intent,int flags,int startId){
        if(intent!=null&&ACTION_START.equals(intent.getAction())){
            showPreparingNotification();
            File job=null;
            try{
                String name=intent.getStringExtra("job");
                if(name==null)throw new IllegalArgumentException("Missing narration");
                job=new File(name);
                if(!job.getCanonicalFile().getParentFile().equals(getFilesDir().getCanonicalFile())||!job.getName().startsWith("reader-job-"))throw new IllegalArgumentException("Invalid narration file");
                JSONObject params=new JSONObject(new String(Files.readAllBytes(job.toPath()),StandardCharsets.UTF_8));
                loadJob(params);
            }catch(Exception e){fail("Cannot load narration: "+e.getMessage());}
            finally{if(job!=null&&job.getName().startsWith("reader-job-"))job.delete();}
            return START_NOT_STICKY;
        }
        return super.onStartCommand(intent,flags,startId);
    }

    private void showPreparingNotification(){
        String channel="openreader_preparing";
        NotificationManager nm=getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(channel,"OpenReader playback preparation",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n=new NotificationCompat.Builder(this,channel).setSmallIcon(android.R.drawable.ic_media_play).setContentTitle("OpenReader").setContentText("Preparing offline narration…").setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).build();
        startForeground(NOTIFICATION_ID,n);
    }

    private void loadJob(JSONObject params)throws Exception{
        resetQueue();
        showPreparingNotification();
        bookId=params.getString("bookId");title=params.optString("title","OpenReader");voiceId=params.getString("voice");
        offlineOnly=params.optBoolean("offlineOnly",true);
        speed=Math.min(2f,Math.max(.5f,(float)params.optDouble("speed",1)));
        pitch=Math.min(1.5f,Math.max(.5f,(float)params.optDouble("pitch",1)));
        chunks=params.getJSONArray("chunks");
        if(chunks.length()==0)throw new IllegalArgumentException("Book has no readable text");
        current=0;nextGenerate=0;active=true;wantsPlay=true;ended=false;error="";
        int minutes=Math.min(60,Math.max(0,params.optInt("timer",0)));
        main.removeCallbacks(sleepAction);if(minutes>0)main.postDelayed(sleepAction,minutes*60000L);
        publish();
        if(ttsFailed)fail("Android TTS is unavailable. Check installed voice data.");
        else if(ttsReady)configureVoice();
    }

    private void configureVoice(){
        try{
            Voice v=ReaderVoicePlugin.findVoice(tts,voiceId,offlineOnly);
            if(v==null||tts.setVoice(v)!=TextToSpeech.SUCCESS){fail("Selected voice is missing. Download offline voice data in Android settings.");return;}
            tts.setPitch(pitch);tts.setSpeechRate(speed);fill();
        }catch(Exception e){fail("Cannot configure text-to-speech engine.");}
    }

    private void resetQueue(){
        resetting=true;active=false;generating=false;
        main.removeCallbacks(synthTimeout);releaseWake();
        generation=UUID.randomUUID().toString();
        if(tts!=null)tts.stop();
        player.stop();player.clearMediaItems();player.setPlayWhenReady(false);
        cleanDir(audioDir);
        audioDir=new File(getCacheDir(),"reader-audio/"+generation);audioDir.mkdirs();
        resetting=false;
    }

    private void fill(){
        if(!active||!ttsReady||generating||nextGenerate>=chunks.length())return;
        if(nextGenerate>current+LOOK_AHEAD)return;
        try{
            int index=nextGenerate;
            JSONObject c=chunks.getJSONObject(index);
            String text=c.getString("text");
            if(text.isEmpty()||text.length()>TextToSpeech.getMaxSpeechInputLength()){fail("Invalid narration segment length.");return;}
            File out=fileFor(index);
            String id=generation+":"+index;
            Bundle opts=new Bundle();
            generating=true;
            if(!synthesisWake.isHeld())synthesisWake.acquire(65000L);
            main.removeCallbacks(synthTimeout);main.postDelayed(synthTimeout,60000);
            int result=tts.synthesizeToFile(text,opts,out,id);
            if(result==TextToSpeech.ERROR)fail("Synthesis failed. Check offline voice installation.");
        }catch(Exception e){fail("Text-to-speech failed: "+e.getMessage());}
    }

    private File fileFor(int index){return new File(audioDir,"part-"+index+".wav");}
    private boolean matches(String id){return active&&id.equals(generation+":"+nextGenerate);}
    private void generationError(String id){if(matches(id))fail("Android could not synthesize this segment. Try a different installed voice.");}
    private void generated(String id){
        if(!matches(id))return;
        main.removeCallbacks(synthTimeout);releaseWake();generating=false;
        int index=nextGenerate++;
        try{
            File f=fileFor(index);
            if(!f.isFile()||f.length()==0){fail("Text-to-speech produced an empty audio file.");return;}
            JSONObject chunk=chunks.getJSONObject(index);
            int p=chunk.optInt("page",0);
            MediaItem item=new MediaItem.Builder().setMediaId(Integer.toString(index)).setUri(Uri.fromFile(f))
                .setMediaMetadata(new MediaMetadata.Builder().setTitle(title).setArtist("Page "+(p+1)+" · OpenReader").build()).build();
            boolean empty=player.getMediaItemCount()==0, waiting=player.getPlaybackState()==Player.STATE_ENDED;
            int appendIndex=player.getMediaItemCount();
            player.addMediaItem(item);
            if(empty){player.prepare();player.setPlayWhenReady(wantsPlay);}
            else if(waiting){player.seekTo(appendIndex,0);player.prepare();player.setPlayWhenReady(wantsPlay);}
            publish();fill();
        }catch(Exception e){fail("Cannot queue synthesized audio: "+e.getMessage());}
    }

    private void trimOld(){
        if(!active||player.getMediaItemCount()<5)return;
        while(player.getCurrentMediaItemIndex()>1){
            MediaItem first=player.getMediaItemAt(0);
            player.removeMediaItem(0);
            try{fileFor(Integer.parseInt(first.mediaId)).delete();}catch(Exception ignored){}
        }
    }

    void command(String action){
        if(!active)return;
        switch(action){
            case "pause": wantsPlay=false;player.pause();publish();break;
            case "resume": wantsPlay=true;player.play();fill();publish();break;
            case "stop": finish("");break;
            case "next": if(current+1<chunks.length())jump(current+1);break;
            case "prev": if(current>0)jump(current-1);else if(player.getMediaItemCount()>0)player.seekTo(0);break;
        }
    }

    private void jump(int index){
        for(int i=0;i<player.getMediaItemCount();i++)if(player.getMediaItemAt(i).mediaId.equals(Integer.toString(index))){player.seekTo(i,0);return;}
        boolean wasPlaying=wantsPlay;
        resetQueue();showPreparingNotification();active=true;wantsPlay=wasPlaying;current=index;nextGenerate=index;publish();
        if(ttsReady)configureVoice();
    }

    private void publish(){
        try{
            JSONObject o=new JSONObject();
            o.put("active",active);o.put("playing",active&&wantsPlay);o.put("preparing",active&&(player.getMediaItemCount()==0||player.getPlaybackState()==Player.STATE_BUFFERING||player.getPlaybackState()==Player.STATE_ENDED));
            o.put("ended",ended);o.put("error",error);o.put("bookId",bookId);o.put("title",title);
            JSONObject c=chunks.optJSONObject(current);
            if(c!=null){o.put("page",c.optInt("page",0));o.put("part",c.optInt("part",0));}
            o.put("updatedAt",System.currentTimeMillis());
            getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putString("status",o.toString()).apply();
        }catch(Exception ignored){}
    }

    private void fail(String reason){finish(reason);}
    private void finish(String reason){
        error=reason;active=false;wantsPlay=false;generating=false;
        main.removeCallbacks(sleepAction);main.removeCallbacks(synthTimeout);releaseWake();
        if(tts!=null)tts.stop();
        resetting=true;player.stop();player.clearMediaItems();resetting=false;
        publish();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
    }

    private void releaseWake(){if(synthesisWake!=null&&synthesisWake.isHeld())synthesisWake.release();}
    private static void cleanDir(File dir){if(dir==null||!dir.exists())return;File[] files=dir.listFiles();if(files!=null)for(File f:files){if(f.isDirectory())cleanDir(f);else f.delete();}dir.delete();}
    @Override public void onTaskRemoved(Intent rootIntent){if(!active)stopSelf();}
    @Override public void onDestroy(){
        if(instance==this)instance=null;
        main.removeCallbacksAndMessages(null);releaseWake();
        if(active){active=false;wantsPlay=false;publish();}
        if(tts!=null){tts.stop();tts.shutdown();tts=null;}
        if(session!=null){session.release();session=null;}
        if(player!=null){player.release();player=null;}
        cleanDir(audioDir);
        super.onDestroy();
    }
}
