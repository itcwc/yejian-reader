package com.yejian.reader;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.BatteryManager;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/**
 * 同步窗口主题。打开阅读菜单时显示系统状态栏，沉浸阅读时只避开屏幕挖孔。
 */
public class ImmersiveBridge {

    private final Activity activity;
    private final FrameLayout readerWindow;
    private final WebView webView;
    private Insets cutoutInsets = Insets.NONE;
    private int statusBarTop = 0;
    private int publishedOverlayTop = -1;
    private boolean immersive = false;
    private boolean readerMenuVisible = false;
    private int shellColor = Color.parseColor("#F2EFE6");

    ImmersiveBridge(Activity activity, FrameLayout readerWindow, WebView webView) {
        this.activity = activity;
        this.readerWindow = readerWindow;
        this.webView = webView;
        ViewCompat.setOnApplyWindowInsetsListener(readerWindow, (view, insets) -> {
            cutoutInsets = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.displayCutout());
            statusBarTop = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.statusBars()).top;
            updateReaderInsets(false);
            return insets;
        });
    }

    private void updateReaderInsets(boolean republish) {
        Insets padding = immersive ? cutoutInsets : Insets.NONE;
        if (readerWindow.getPaddingLeft() != padding.left || readerWindow.getPaddingTop() != padding.top
                || readerWindow.getPaddingRight() != padding.right || readerWindow.getPaddingBottom() != padding.bottom) {
            readerWindow.setPadding(padding.left, padding.top, padding.right, padding.bottom);
        }

        // 挖孔由原生容器避开；系统状态栏只偏移工具栏，不改变 WebView 高度或正文页码。
        float density = readerWindow.getResources().getDisplayMetrics().density;
        int overlayTop = (int) Math.ceil(Math.max(0, statusBarTop - padding.top) / density);
        if (republish || overlayTop != publishedOverlayTop) {
            publishedOverlayTop = overlayTop;
            webView.evaluateJavascript(
                    "if (document.documentElement) {"
                    + "document.documentElement.style.setProperty('--yejian-reader-content-top','0px');"
                    + "document.documentElement.style.setProperty('--yejian-reader-overlay-top','" + overlayTop + "px');}",
                    null);
        }
    }

    @JavascriptInterface
    public void setSystemBars(boolean reading, String color) {
        final int parsedColor;
        try {
            parsedColor = Color.parseColor(color);
        } catch (IllegalArgumentException ignored) {
            return;
        }
        activity.runOnUiThread(() -> {
            immersive = reading;
            if (!reading) readerMenuVisible = false;
            shellColor = parsedColor;
            apply();
        });
    }

    @JavascriptInterface
    public void setImmersive(boolean enabled) {
        activity.runOnUiThread(() -> {
            immersive = enabled;
            if (!enabled) readerMenuVisible = false;
            apply();
        });
    }

    @JavascriptInterface
    public void setReaderMenuVisible(boolean visible) {
        activity.runOnUiThread(() -> {
            if (readerMenuVisible == visible) return;
            readerMenuVisible = visible;
            if (immersive && !activity.isFinishing() && !activity.isDestroyed()) {
                updateSystemBars(WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView()));
            }
        });
    }

    /** 兼容仍调用旧接口的页面。 */
    @JavascriptInterface
    public void setReaderSettingsOpen(boolean open) {
        setReaderMenuVisible(open);
    }

    @JavascriptInterface
    public int getBatteryPercent() {
        BatteryManager battery = (BatteryManager) activity.getSystemService(Context.BATTERY_SERVICE);
        return battery == null ? -1 : battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
    }

    /** 网页主题变化时同步窗口底色（阅读页传纸面颜色，其它页面传应用背景色）。 */
    @JavascriptInterface
    public void setShellColor(String color) {
        final int parsedColor;
        try {
            parsedColor = Color.parseColor(color);
        } catch (IllegalArgumentException ignored) {
            return;
        }
        activity.runOnUiThread(() -> {
            shellColor = parsedColor;
            apply();
        });
    }

    /** 从后台返回时恢复当前页面的系统栏设置。 */
    void reapply() {
        activity.runOnUiThread(this::apply);
    }

    private void apply() {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        Window window = activity.getWindow();

        // 阅读时让原生背景覆盖挖孔安全区，正文由容器内边距避开挖孔。
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = window.getAttributes();
            int cutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
            if (immersive) {
                cutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                        ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                        : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }
            if (attributes.layoutInDisplayCutoutMode != cutoutMode) {
                attributes.layoutInDisplayCutoutMode = cutoutMode;
                window.setAttributes(attributes);
            }
        }
        WindowCompat.setDecorFitsSystemWindows(window, !immersive);

        readerWindow.setBackgroundColor(shellColor);
        webView.setBackgroundColor(shellColor);
        updateReaderInsets(true);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(
                WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                        | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.setBackgroundDrawable(new ColorDrawable(shellColor));
        window.getDecorView().setBackgroundColor(shellColor);
        int systemBarColor = immersive ? Color.TRANSPARENT : shellColor;
        window.setStatusBarColor(systemBarColor);
        window.setNavigationBarColor(systemBarColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.setNavigationBarDividerColor(systemBarColor);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        boolean lightBars = isLight(shellColor);
        controller.setAppearanceLightStatusBars(lightBars);
        controller.setAppearanceLightNavigationBars(lightBars);
        updateSystemBars(controller);
        ViewCompat.requestApplyInsets(readerWindow);
    }

    private void updateSystemBars(WindowInsetsControllerCompat controller) {
        if (immersive) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.navigationBars());
            if (readerMenuVisible) controller.show(WindowInsetsCompat.Type.statusBars());
            else controller.hide(WindowInsetsCompat.Type.statusBars());
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }

    private static boolean isLight(int color) {
        double luminance =
                0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color);
        return luminance > 160;
    }
}
