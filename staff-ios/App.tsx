import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  Vibration,
} from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useAudioPlayer, setAudioModeAsync } from "expo-audio";
import * as Print from "expo-print";
import {
  WebView,
  WebViewMessageEvent,
  WebViewNavigation,
} from "react-native-webview";
import { useStaffPush } from "./lib/useStaffPush";
import { bridge } from "./lib/bridge";
const policy = require("./lib/navigation.cjs");
const config = Constants.expoConfig?.extra;
const variant = config?.variant;
if (!["admin", "warehouse"].includes(variant))
  throw Error("Missing staff app variant");
const startUrl =
  variant === "admin"
    ? "https://gostore.mn/admin/"
    : "https://gostore.mn/warehouse/ulaanbaatar/";

function StaffApp() {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const contentWidth = width - insets.left - insets.right;
  const contentHeight = height - insets.top - insets.bottom;
  const compact = contentWidth < 390 || contentHeight < 500;
  const scannerSideBySide = contentWidth >= 500 && width > height;
  const enlargedText = fontScale >= 1.35;
  const scanSound=useAudioPlayer(require('./assets/scan.wav'));
  const web = useRef<WebView<{}>>(null),
    lastUrl = useRef(startUrl),
    scanBusy = useRef(false),
    printing = useRef(false),
    scanFromWeb = useRef(false),
    scanSession = useRef(0),
    lastScan = useRef({code: "", at: 0});
  const [authenticated, setAuthenticated] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false),
    [canBack, setCanBack] = useState(false),
    [scanner, setScanner] = useState(false),
    [privacy, setPrivacy] = useState(false),
    [torch, setTorch] = useState(false),
    [zoom, setZoom] = useState(0),
    [qrOnly, setQrOnly] = useState(false),
    [scanStatus, setScanStatus] = useState("Кодыг камерт харуулна уу");
  const push=useStaffPush(variant,authenticated,js=>{
    if(policy.panel(lastUrl.current,variant))web.current?.injectJavaScript(js);
  },()=>{
    if(variant==='admin')navigate('orders');
    else web.current?.reload();
  });
  const [permission, requestPermission] = useCameraPermissions();
  useEffect(() => {
    void setAudioModeAsync({playsInSilentMode:false,shouldPlayInBackground:false}).catch(()=>{});
    const subscription = AppState.addEventListener("change", (state) => {
      setPrivacy(state !== "active");
      if (state === "background") closeScanner();
    });
    return () => subscription.remove();
  }, []);
  function navigate(page: string) {
    if (authenticated && variant === "admin")
      web.current?.injectJavaScript(
        `document.querySelector('button[data-page="${page}"]')?.click();true;`,
      );
  }
  function reload() {
    Alert.alert(
      "Хуудсыг шинэчлэх үү?",
      "Хадгалаагүй өөрчлөлт алдагдаж болно. Илгээсэн үйлдлийн үр дүнг эхлээд шалгаарай.",
      [
        { text: "Болих", style: "cancel" },
        {
          text: "Шинэчлэх",
          onPress: () => {
            setError(false);
            setLoading(true);
            web.current?.reload();
          },
        },
      ],
    );
  }
  function closeScanner() {
    scanSession.current++;scanBusy.current=false;setTorch(false);setScanner(false);
    if(scanFromWeb.current)web.current?.injectJavaScript("document.querySelector('#qr-scanner')?.close();true;");
    scanFromWeb.current=false;
  }
  async function openScanner(fromWeb = false) {
    if (!authenticated) return;
    const request=++scanSession.current;
    const result = permission?.granted ? permission : await requestPermission();
    if(request!==scanSession.current||AppState.currentState!=="active")return;
    if (!result.granted) {
      Alert.alert(
        "Камерын эрх шаардлагатай",
        "Тохиргооноос камерын эрхийг зөвшөөрнө үү.",
        [
          { text: "Болих", style: "cancel" },
          { text: "Тохиргоо", onPress: () => void Linking.openSettings() },
        ],
      );
      return;
    }
    scanSession.current++;scanFromWeb.current=fromWeb;scanBusy.current=false;
    lastScan.current={code:"",at:0};setTorch(false);setZoom(0);setScanStatus("Кодыг камерт харуулна уу");
    setScanner(true);
  }
  function webScannerFallback(){
    scanFromWeb.current=false;closeScanner();
    web.current?.injectJavaScript("(()=>{const d=document.querySelector('#qr-scanner');if(d&&!d.open)d.showModal();if(typeof startBatchCamera==='function')startBatchCamera(true);})();true;");
  }
  function scanned(value: string) {
    if (scanBusy.current || !authenticated || !policy.panel(lastUrl.current,variant)) return;
    const code = policy.scan(value);
    if (!code) {
      setScanStatus("GS- захиалгын эсвэл GB- багцын кодыг уншуулна уу");
      return;
    }
    if(code===lastScan.current.code&&Date.now()-lastScan.current.at<3000)return;
    lastScan.current={code,at:Date.now()};scanBusy.current=true;Vibration.vibrate(70);
    void scanSound.seekTo(0).then(()=>scanSound.play()).catch(()=>{});
    setScanStatus("Уншлаа: "+code);
    if(scanFromWeb.current){
      web.current?.injectJavaScript("window.warehouseNativeScan?.("+JSON.stringify(code)+","+scanSession.current+");true;");
      return;
    }
    closeScanner();
    web.current?.injectJavaScript(
      `(()=>{const input=document.getElementById('scan-code');if(input){input.value=${JSON.stringify(code)};document.getElementById('scan-form')?.requestSubmit();}})();true;`,
    );
  }
  async function message(event: WebViewMessageEvent) {
    if (!policy.panel(event.nativeEvent.url, variant)) return;
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if(push.message(data))return;
      if (data.type === "state" && typeof data.authenticated === "boolean") {
        setAuthenticated(data.authenticated);
        if(!data.authenticated)closeScanner();
        return;
      }
      if(variant==="warehouse"&&authenticated){
        if(data.type==="scan-open"){await openScanner(true);return;}
        if(data.type==="scan-close"){closeScanner();return;}
        if(data.type==="scan-result"&&scanFromWeb.current&&data.session===scanSession.current){
          if(data.keepOpen===true){setScanStatus(String(data.status||"Уншлаа").slice(0,250));const session=scanSession.current;setTimeout(()=>{if(scanSession.current===session)scanBusy.current=false;},900);}
          else closeScanner();return;
        }
      }
      if (
        data.type === "print" &&
        variant === "warehouse" &&
        authenticated &&
        !printing.current &&
        typeof data.html === "string" &&
        data.html.length < 2000000
      ) {
        printing.current = true;
        try {
          await Print.printAsync({ html: data.html });
        } catch {
          Alert.alert("Хэвлэх", "Хэвлэх үйлдэл дууссангүй. Дахин оролдоно уу.");
        } finally {
          printing.current = false;
        }
      }
    } catch {
      /* Ignore unknown web messages. */
    }
  }
  function allow(request: WebViewNavigation & { isTopFrame?: boolean }) {
    if (request.isTopFrame === false) return true;
    const url = request.url;
    if (url === "about:blank") return true;
    if (policy.panel(url, variant) || policy.photo(url, variant)) return true;
    if (request.navigationType === "click" && policy.external(url))
      void Linking.openURL(url).catch(() =>
        Alert.alert("Холбоос", "Холбоос нээх боломжгүй."),
      );
    return false;
  }
  const tabs =
    variant === "admin"
      ? [
          ["overview", "Хяналт"],
          ["orders", "Захиалга"],
          ["products", "Бараа"],
          ["warehouse", "Агуулах"],
        ]
      : [];
  return (
    <SafeAreaView style={s.safe} edges={["top", "bottom", "left", "right"]}>
      <StatusBar style={scanner ? "light" : "dark"} />
      <View style={s.header}>
        <View style={[s.headerContent, compact && s.compactHeader]}>
          <View style={s.brand}>
            <Text numberOfLines={2} style={[s.title, compact && s.compactTitle]}>{config?.title}</Text>
            <Text numberOfLines={2} style={s.subtitle}>{config?.subtitle}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"Мэдэгдэл: " + push.status}
            accessibilityState={{ disabled: push.busy }}
            style={[s.action, s.notificationAction]}
            onPress={push.show}
            disabled={push.busy}
          >
            <Text style={s.notificationText}>{push.busy ? "…" : "Мэдэгдэл"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Хуудсыг шинэчлэх"
            style={s.action}
            onPress={reload}
          >
            <Text style={s.actionText}>↻</Text>
          </Pressable>
        </View>
      </View>
      <View style={s.body}>
        <WebView<{}>
          ref={web}
          source={{ uri: startUrl }}
          originWhitelist={["https://*", "about:*"]}
          onShouldStartLoadWithRequest={allow}
          onMessage={message}
          injectedJavaScript={bridge}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled={false}
          // With sharedCookiesEnabled, disabling cache selects WKWebView's
          // non-persistent data store and loses the warehouse device cookie.
          // API responses remain no-store; persistence does not cache order data.
          incognito={false}
          cacheEnabled
          allowsBackForwardNavigationGestures
          allowsInlineMediaPlayback
          mediaCapturePermissionGrantType="prompt"
          applicationNameForUserAgent={"GOStoreStaff/" + variant + "/1.0.0"}
          onNavigationStateChange={(state) => {
            lastUrl.current = state.url;
            setCanBack(state.canGoBack);
          }}
          onLoadStart={() => {
            closeScanner();
            setLoading(true);
            setError(false);
          }}
          onLoadEnd={() => setLoading(false)}
          onError={() => {
            setLoading(false);
            setError(true);
          }}
          onHttpError={(e) => {
            if (policy.panel(e.nativeEvent.url, variant)) {
              setLoading(false);
              setError(true);
            }
          }}
          onContentProcessDidTerminate={() => {
            setAuthenticated(false);
            setError(true);
            setLoading(false);
          }}
          setSupportMultipleWindows={false}
          onOpenWindow={(e) => {
            if (policy.external(e.nativeEvent.targetUrl))
              void Linking.openURL(e.nativeEvent.targetUrl).catch(() => {});
          }}
          style={s.web}
        />
        {loading && (
          <View pointerEvents="none" style={s.loading}>
            <ActivityIndicator color="#FA641B" />
            <Text style={[s.muted, s.loadingText]}>Ачаалж байна…</Text>
          </View>
        )}
        {error && (
          <ScrollView style={s.error} contentContainerStyle={s.errorContent}>
            <View style={s.errorCard}>
              <Text style={s.errorTitle}>Холболт тасарлаа</Text>
              <Text style={s.errorBody}>
                Интернэтээ шалгаад дахин холбоно уу. Өмнөх үйлдэл илгээгдсэн бол
                үр дүнг шалгаж байж давтана.
              </Text>
              <Pressable
                accessibilityRole="button"
                style={s.primary}
                onPress={() => {
                  setError(false);
                  web.current?.reload();
                }}
              >
                <Text style={s.primaryText}>Дахин холбогдох</Text>
              </Pressable>
            </View>
          </ScrollView>
        )}
      </View>
      <View style={s.nav}>
        <View style={[s.navContent, compact && s.compactNav, enlargedText && s.wrapNav]}>
          {tabs.map(([id, title]) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              disabled={!authenticated}
              style={[s.tab, enlargedText && s.wrapTab, !authenticated && s.disabled]}
              onPress={() => navigate(id)}
            >
              <Text style={s.tabText}>{title}</Text>
            </Pressable>
          ))}
          {variant === "warehouse" && (
            <>
              <Pressable
                accessibilityRole="button"
                style={[s.tab, !canBack && s.disabled]}
                disabled={!canBack}
                onPress={() => web.current?.goBack()}
              >
                <Text style={s.tabText}>← Буцах</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={[s.scan, !authenticated && s.disabled]}
                disabled={!authenticated}
                onPress={() => void openScanner()}
              >
                <Text style={s.primaryText}>QR уншуулах</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
      <Modal
        visible={scanner}
        animationType="slide"
        supportedOrientations={["portrait", "portrait-upside-down", "landscape-left", "landscape-right"]}
        onRequestClose={closeScanner}
      >
        <SafeAreaView style={s.scanner}>
          <View style={[s.scanHeader, compact && s.compactScanHeader]}>
            <Text style={s.scanTitle}>Захиалга эсвэл багцын QR</Text>
            <Pressable accessibilityRole="button" style={s.action} onPress={closeScanner}>
              <Text style={s.primaryText}>Хаах</Text>
            </Pressable>
          </View>
          <View style={[s.scannerBody, scannerSideBySide && s.scannerLandscape]}>
            <View style={s.cameraPanel}>
              {scanner && permission?.granted && (
                <CameraView
                  style={s.camera}
                  facing="back"
                  autofocus="on"
                  enableTorch={torch}
                  zoom={zoom}
                  onMountError={() => {
                    setTorch(false);
                    setScanStatus("Камер ассангүй. Эрхээ шалгаад дахин нээнэ үү.");
                  }}
                  barcodeScannerSettings={{
                    barcodeTypes: qrOnly ? ["qr"] : ["qr", "code128", "code39"],
                  }}
                  onBarcodeScanned={(r) => scanned(r.data)}
                />
              )}
            </View>
            <ScrollView
              style={scannerSideBySide ? s.scanSidebar : [s.scanBottom, { maxHeight: Math.round(contentHeight * 0.47) }]}
              contentContainerStyle={s.scanCommandArea}
              showsVerticalScrollIndicator={false}
            >
              <Text accessibilityLiveRegion="polite" style={s.scanResult}>{scanStatus}</Text>
              <View style={s.scanControls}><Pressable accessibilityRole="button" style={s.scanButton} onPress={webScannerFallback}><Text style={s.scanButtonText}>Вэб камер / Зургаас унших</Text></Pressable></View>
              <View style={s.scanControls}>
                <Pressable accessibilityRole="button" accessibilityLabel="Камерын гэрэл" accessibilityState={{selected:torch}} style={s.scanButton} onPress={()=>setTorch(!torch)}><Text style={s.scanButtonText}>{torch?"Гэрэл унтраах":"Гэрэл асаах"}</Text></Pressable>
                <Pressable accessibilityRole="button" style={s.scanButton} onPress={()=>setQrOnly(!qrOnly)}><Text style={s.scanButtonText}>{qrOnly?"Зөвхөн QR":"QR + Бар код"}</Text></Pressable>
              </View>
              <View style={s.scanControls}>
                <Pressable accessibilityRole="button" accessibilityLabel="Багасгах" style={[s.scanButton,s.zoomButton]} onPress={()=>setZoom(Math.max(0,zoom-.05))}><Text style={s.scanButtonText}>−</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Томруулалтыг сэргээх" style={s.scanButton} onPress={()=>setZoom(0)}><Text style={s.scanButtonText}>Томруулалт {Math.round(zoom*100)}%</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Томруулах" style={[s.scanButton,s.zoomButton]} onPress={()=>setZoom(Math.min(.5,zoom+.05))}><Text style={s.scanButtonText}>+</Text></Pressable>
              </View>
              <Text style={s.scanHint}>Код унших нь мэдээллийг нээнэ. Хүлээн авалт, илгээлтийг агуулахын хуудсанд батална.</Text>
            </ScrollView>
          </View>
        </SafeAreaView>
      </Modal>
      {privacy && (
        <View style={s.privacy}>
          <Text style={s.privacyTitle}>{config?.title}</Text>
          <Text style={s.muted}>Ажлын мэдээлэл хамгаалагдсан</Text>
        </View>
      )}
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <StaffApp />
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#fff" },
  header: {
    borderBottomWidth: 1,
    borderBottomColor: "#e9ecf2",
  },
  headerContent: {
    width: "100%",
    maxWidth: 980,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  compactHeader: { paddingHorizontal: 12, paddingVertical: 3, gap: 4 },
  brand: { flex: 1, minWidth: 0 },
  title: { fontSize: 19, fontWeight: "800", color: "#262263" },
  compactTitle: { fontSize: 17 },
  subtitle: { fontSize: 12, color: "#68748a", marginTop: 3 },
  action: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  notificationAction: { maxWidth: "31%", paddingHorizontal: 3 },
  notificationText: { fontSize: 13, color: "#262263", fontWeight: "700", textAlign: "center" },
  actionText: { fontSize: 29, color: "#262263" },
  body: { flex: 1 },
  web: { flex: 1 },
  loading: {
    position: "absolute",
    top: 10,
    alignSelf: "center",
    maxWidth: "90%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 14,
    backgroundColor: "#fff",
  },
  muted: { fontSize: 13, color: "#68748a" },
  loadingText: { flexShrink: 1 },
  error: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#f5f6fa",
  },
  errorContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 18,
  },
  errorCard: { width: "100%", maxWidth: 460, alignItems: "center" },
  errorTitle: { fontSize: 23, fontWeight: "700", color: "#262263", textAlign:"center" },
  errorBody: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: "center",
    marginVertical: 18,
    color: "#56627b",
  },
  primary: { padding: 16, backgroundColor: "#262263", borderRadius: 14 },
  primaryText: { color: "#fff", fontWeight: "700", fontSize: 15, textAlign: "center" },
  nav: {
    borderTopWidth: 1,
    borderTopColor: "#e9ecf2",
  },
  navContent: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 980,
    alignSelf: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 6,
  },
  compactNav: { paddingHorizontal: 8, paddingVertical: 4, gap: 4 },
  wrapNav: { flexWrap: "wrap" },
  wrapTab: { flexGrow: 1, flexShrink: 0, flexBasis: "40%" },
  tab: {
    flex: 1,
    minHeight: 44,
    minWidth: 0,
    paddingHorizontal: 4,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "#f3f5fa",
  },
  tabText: { fontSize: 13, fontWeight: "700", color: "#262263", textAlign: "center" },
  disabled: { opacity: 0.4 },
  scan: {
    flex: 2,
    minHeight: 44,
    minWidth: 0,
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#262263",
    borderRadius: 12,
  },
  scanner: { flex: 1, backgroundColor: "#17152f" },
  scanHeader: { paddingHorizontal: 16, paddingVertical: 6, gap: 8, flexDirection: "row", alignItems: "center" },
  compactScanHeader: { paddingHorizontal: 10, paddingVertical: 2 },
  scanTitle: { flex: 1, minWidth: 0, color: "#fff", fontSize: 17, fontWeight: "700" },
  scannerBody: { flex: 1, gap: 6 },
  scannerLandscape: { flexDirection: "row" },
  cameraPanel: { flex: 1, minWidth: 0, minHeight: 80, backgroundColor: "#0d0b1f" },
  camera: { flex: 1 },
  scanSidebar: { flex: 0, width: "42%", maxWidth: 330, minHeight: 0 },
  scanBottom: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  scanCommandArea: { width: "100%", maxWidth: 630, alignSelf: "center", paddingHorizontal: 10, paddingTop: 4, paddingBottom: 8, gap: 6 },
  scanResult: { color:"#fff",fontSize:15,textAlign:"center",paddingVertical:4 },
  scanControls: { flexDirection:"row",gap:6 },
  scanButton: { flex:1,minWidth:0,minHeight:44,backgroundColor:"#ff641b",borderRadius:10,alignItems:"center",justifyContent:"center",padding:6 },
  scanButtonText: { color: "#201942", fontWeight: "700", fontSize: 14, textAlign: "center" },
  zoomButton: { flex: 0, minWidth: 44 },
  scanHint: { color: "#dedbef", fontSize: 13, lineHeight: 18 },
  privacy: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#f5f6fa",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  privacyTitle: {
    fontSize: 25,
    color: "#262263",
    fontWeight: "800",
    marginBottom: 10,
  },
});
