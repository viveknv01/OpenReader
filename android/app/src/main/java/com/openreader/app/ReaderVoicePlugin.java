package com.openreader.app;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.json.JSONObject;

@CapacitorPlugin(name="ReaderVoice")
public class ReaderVoicePlugin extends Plugin {
    private final Handler main=new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private boolean ready=false, failed=false, initializing=false;
    private final List<Runnable> waiting=new ArrayList<>();
    private final List<PluginCall> waitingCalls=new ArrayList<>();

    private void requireEngine(PluginCall call,Runnable action){
        main.post(()->{
            if(ready){action.run();return;}
            if(failed){call.reject("Android TTS could not initialize. Check Text-to-speech settings.");return;}
            waiting.add(action);waitingCalls.add(call);
            if(initializing)return;
            initializing=true;
            tts=new TextToSpeech(getContext().getApplicationContext(),result->main.post(()->{
                if(result!=TextToSpeech.SUCCESS){
                    failed=true;
                    for(PluginCall c:waitingCalls)c.reject("No functioning text-to-speech engine.");
                }else{
                    ready=true;
                    for(Runnable r:new ArrayList<>(waiting))r.run();
                }
                waiting.clear();waitingCalls.clear();
            }),"com.google.android.tts");
        });
    }

    @PluginMethod public void voices(PluginCall call){
        requireEngine(call,()->{
            try{
                Set<Voice> set=tts.getVoices();List<Voice> list=new ArrayList<>();
                if(set!=null)list.addAll(set);
                list.sort(Comparator.comparing(v->v.getLocale().toLanguageTag()+v.getName()));
                JSArray out=new JSArray();
                for(Voice v:list){
                    JSObject o=new JSObject();
                    o.put("id",v.getName());o.put("name",v.getName());o.put("lang",v.getLocale().toLanguageTag());
                    o.put("offline",!v.isNetworkConnectionRequired()&&!v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED));
                    out.put(o);
                }
                JSObject result=new JSObject();result.put("voices",out);call.resolve(result);
            }catch(Exception e){call.reject("Could not list Android voices",e);}
        });
    }

    static Voice findVoice(TextToSpeech engine,String id,boolean offlineOnly){
        Set<Voice> set=engine.getVoices();if(set==null)return null;
        for(Voice v:set)if(v.getName().equals(id)){
            if(offlineOnly&&(v.isNetworkConnectionRequired()||v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)))return null;
            return v;
        }
        return null;
    }

    @PluginMethod public void preview(PluginCall call){
        requireEngine(call,()->{
            try{
                ReaderPlaybackService live=ReaderPlaybackService.instance;
                if(live!=null&&live.isActive()){call.reject("Stop narration before testing a voice.");return;}
                Voice selected=findVoice(tts,call.getString("voice",""),call.getBoolean("offlineOnly",true));
                if(selected==null){call.reject("Selected voice is not available offline. Install its voice data.");return;}
                if(tts.setVoice(selected)!=TextToSpeech.SUCCESS){call.reject("Cannot select voice");return;}
                tts.setSpeechRate(call.getData().optDouble("speed",1)>0?(float)call.getData().optDouble("speed",1):1f);
                tts.setPitch((float)call.getData().optDouble("pitch",1));
                String lang=selected.getLocale().getLanguage();
                String sample=lang.equals("ml")?"നമസ്കാരം. ഓപ്പൺ റീഡറിലേക്ക് സ്വാഗതം.":lang.equals("hi")?"नमस्ते, ओपन रीडर में आपका स्वागत है।":"Welcome to OpenReader. Enjoy your reading.";
                if(tts.speak(sample,TextToSpeech.QUEUE_FLUSH,null,"preview")==TextToSpeech.ERROR){call.reject("Voice preview failed.");return;}
                call.resolve();
            }catch(Exception e){call.reject("Voice preview failed",e);}
        });
    }

    @PluginMethod public void start(PluginCall call){
        try{
            JSONObject data=call.getData();
            if(data.optJSONArray("chunks")==null||data.optJSONArray("chunks").length()==0){call.reject("No narration text");return;}
            byte[] bytes=data.toString().getBytes(StandardCharsets.UTF_8);
            if(bytes.length>24*1024*1024){call.reject("This narration queue is too large. Start at a later page.");return;}
            File file=new File(getContext().getFilesDir(),"reader-job-"+UUID.randomUUID()+".json");
            Files.write(file.toPath(),bytes);
            main.post(()->{
                try{
                    if(tts!=null)tts.stop();
                    Intent i=new Intent(getContext(),ReaderPlaybackService.class);
                    i.setAction(ReaderPlaybackService.ACTION_START);
                    i.putExtra("job",file.getAbsolutePath());
                    ContextCompat.startForegroundService(getContext(),i);
                    call.resolve();
                }catch(Exception e){file.delete();call.reject("Could not start Android playback. Keep OpenReader visible when pressing Play.",e);}
            });
        }catch(Exception e){call.reject("Could not prepare narration",e);}
    }

    @PluginMethod public void command(PluginCall call){
        final String action=call.getString("action","");
        main.post(()->{
            try{
                if(action.equals("stop")&&tts!=null)tts.stop();
                ReaderPlaybackService live=ReaderPlaybackService.instance;
                if(live!=null)live.command(action);
                call.resolve();
            }catch(Exception e){call.reject("Playback command failed",e);}
        });
    }

    @PluginMethod public void status(PluginCall call){
        main.post(()->{
            try{
                ReaderPlaybackService live=ReaderPlaybackService.instance;
                String json=getContext().getSharedPreferences(ReaderPlaybackService.PREFS,Context.MODE_PRIVATE).getString("status","{}");
                JSObject result=new JSObject(json);
                if(live==null){result.put("active",false);result.put("playing",false);result.put("preparing",false);}
                call.resolve(result);
            }catch(Exception e){call.reject("Could not read playback status",e);}
        });
    }

    @Override protected void handleOnDestroy(){
        main.post(()->{if(tts!=null){tts.stop();tts.shutdown();tts=null;}});
        super.handleOnDestroy();
    }
}
