package app.shut.keychain;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.util.Base64;
import android.view.View;
import android.view.Window;

import androidx.activity.result.ActivityResult;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;

/**
 * Файлы и печать. WebView в приложении не умеет ни скачивать файлы, ни печатать, поэтому:
 *  - save: системное окно «Сохранить», человек сам выбирает папку (разрешение на память телефона не нужно);
 *  - print: системное окно печати, там же «Сохранить как PDF»;
 *  - bars: цвет под строкой состояния и полосой навигации в тон темы.
 */
@CapacitorPlugin(name = "ShutFile")
public class ShutFilePlugin extends Plugin {
    private byte[] pending; // содержимое живёт в памяти, пока открыто окно сохранения

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "shut");
        String type = call.getString("type", "application/octet-stream");
        byte[] data;
        try { data = Base64.decode(call.getString("data", ""), Base64.DEFAULT); } catch (Exception e) { call.reject("bad arguments", "args"); return; }
        if (pending != null) { call.reject("busy", "busy"); return; }
        pending = data;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(type == null || type.isEmpty() ? "application/octet-stream" : type);
        i.putExtra(Intent.EXTRA_TITLE, name);
        try { startActivityForResult(call, i, "saved"); } catch (Exception e) { pending = null; call.reject("no file picker", "unavailable"); }
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        byte[] data = pending;
        pending = null;
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        JSObject r = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) { r.put("saved", false); call.resolve(r); return; }
        if (data == null) { call.reject("data lost", "io"); return; }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new Exception("no stream");
            out.write(data);
        } catch (Exception e) { call.reject("write error: " + e.getMessage(), "io"); return; }
        r.put("saved", true);
        call.resolve(r);
    }

    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "SHUT");
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter web = getBridge().getWebView().createPrintDocumentAdapter(name);
                pm.print(name, new PrintDocumentAdapter() {
                    @Override public void onStart() { web.onStart(); }
                    @Override public void onLayout(PrintAttributes o, PrintAttributes n, CancellationSignal c, LayoutResultCallback cb, Bundle b) { web.onLayout(o, n, c, cb, b); }
                    @Override public void onWrite(PageRange[] p, ParcelFileDescriptor d, CancellationSignal c, WriteResultCallback cb) { web.onWrite(p, d, c, cb); }
                    @Override public void onFinish() { web.onFinish(); call.resolve(); }
                }, new PrintAttributes.Builder().build());
            } catch (Exception e) { call.reject("print error: " + e.getMessage(), "unavailable"); }
        });
    }

    @PluginMethod
    public void bars(PluginCall call) {
        int color;
        try { color = Color.parseColor(call.getString("color", "#0B0C0E")); } catch (Exception e) { call.reject("bad arguments", "args"); return; }
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", true));
        getActivity().runOnUiThread(() -> {
            Window w = getActivity().getWindow();
            View content = w.findViewById(android.R.id.content);
            if (content != null) content.setBackgroundColor(color);
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
            c.setAppearanceLightStatusBars(!dark);
            c.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }
}
