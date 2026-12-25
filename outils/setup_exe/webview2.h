// Généré depuis le paquet webview2-com-sys 0.39.1 (licence MIT) : ordre exact des méthodes de WebView2, rien d'autre.
#pragma once
struct WVColor { BYTE A, R, G, B; };
static const GUID IID_ICoreWebView2 = {0x76eceacb, 0x0462, 0x4d94, {0xac, 0x83, 0x42, 0x3a, 0x67, 0x93, 0x77, 0x5e}};
struct ICoreWebView2 : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE Settings(void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE Source(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Navigate(LPCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE NavigateToString(LPCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_NavigationStarting(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_NavigationStarting(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_ContentLoading(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_ContentLoading(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_SourceChanged(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_SourceChanged(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_HistoryChanged(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_HistoryChanged(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_NavigationCompleted(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_NavigationCompleted(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_FrameNavigationStarting(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_FrameNavigationStarting(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_FrameNavigationCompleted(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_FrameNavigationCompleted(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_ScriptDialogOpening(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_ScriptDialogOpening(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_PermissionRequested(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_PermissionRequested(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_ProcessFailed(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_ProcessFailed(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE AddScriptToExecuteOnDocumentCreated(LPCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE RemoveScriptToExecuteOnDocumentCreated(LPCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE ExecuteScript(LPCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE CapturePreview(int, void*, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Reload() = 0;
    virtual HRESULT STDMETHODCALLTYPE PostWebMessageAsJson(LPCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE PostWebMessageAsString(LPCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_WebMessageReceived(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_WebMessageReceived(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE CallDevToolsProtocolMethod(LPCWSTR, LPCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE BrowserProcessId(UINT32*) = 0;
    virtual HRESULT STDMETHODCALLTYPE CanGoBack(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE CanGoForward(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GoBack() = 0;
    virtual HRESULT STDMETHODCALLTYPE GoForward() = 0;
    virtual HRESULT STDMETHODCALLTYPE GetDevToolsProtocolEventReceiver(LPCWSTR, void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE Stop() = 0;
    virtual HRESULT STDMETHODCALLTYPE add_NewWindowRequested(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_NewWindowRequested(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_DocumentTitleChanged(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_DocumentTitleChanged(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE DocumentTitle(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE AddHostObjectToScript(LPCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE RemoveHostObjectFromScript(LPCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE OpenDevToolsWindow() = 0;
    virtual HRESULT STDMETHODCALLTYPE add_ContainsFullScreenElementChanged(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_ContainsFullScreenElementChanged(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE ContainsFullScreenElement(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_WebResourceRequested(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_WebResourceRequested(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE AddWebResourceRequestedFilter(LPCWSTR, int) = 0;
    virtual HRESULT STDMETHODCALLTYPE RemoveWebResourceRequestedFilter(LPCWSTR, int) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_WindowCloseRequested(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_WindowCloseRequested(INT64) = 0;
};
static const GUID IID_ICoreWebView2_2 = {0x9e8f0cf8, 0xe670, 0x4b5e, {0xb2, 0xbc, 0x73, 0xe0, 0x61, 0xe3, 0x18, 0x4c}};
struct ICoreWebView2_2 : ICoreWebView2 {
    virtual HRESULT STDMETHODCALLTYPE add_WebResourceResponseReceived(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_WebResourceResponseReceived(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE NavigateWithWebResourceRequest(void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_DOMContentLoaded(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_DOMContentLoaded(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE CookieManager(void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE Environment(void**) = 0;
};
static const GUID IID_ICoreWebView2_3 = {0xa0d6df20, 0x3b92, 0x416d, {0xaa, 0x0c, 0x43, 0x7a, 0x9c, 0x72, 0x78, 0x57}};
struct ICoreWebView2_3 : ICoreWebView2_2 {
    virtual HRESULT STDMETHODCALLTYPE TrySuspend(void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Resume() = 0;
    virtual HRESULT STDMETHODCALLTYPE IsSuspended(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetVirtualHostNameToFolderMapping(LPCWSTR, LPCWSTR, int) = 0;
    virtual HRESULT STDMETHODCALLTYPE ClearVirtualHostNameToFolderMapping(LPCWSTR) = 0;
};
static const GUID IID_ICoreWebView2Settings = {0xe562e4f0, 0xd7fa, 0x43ac, {0x8d, 0x71, 0xc0, 0x51, 0x50, 0x49, 0x9f, 0x00}};
struct ICoreWebView2Settings : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE IsScriptEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetIsScriptEnabled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsWebMessageEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetIsWebMessageEnabled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE AreDefaultScriptDialogsEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetAreDefaultScriptDialogsEnabled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsStatusBarEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetIsStatusBarEnabled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE AreDevToolsEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetAreDevToolsEnabled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE AreDefaultContextMenusEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetAreDefaultContextMenusEnabled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE AreHostObjectsAllowed(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetAreHostObjectsAllowed(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsZoomControlEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetIsZoomControlEnabled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsBuiltInErrorPageEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetIsBuiltInErrorPageEnabled(BOOL) = 0;
};
static const GUID IID_ICoreWebView2Settings2 = {0xee9a0f68, 0xf46c, 0x4e32, {0xac, 0x23, 0xef, 0x8c, 0xac, 0x22, 0x4d, 0x2a}};
struct ICoreWebView2Settings2 : ICoreWebView2Settings {
    virtual HRESULT STDMETHODCALLTYPE UserAgent(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetUserAgent(LPCWSTR) = 0;
};
static const GUID IID_ICoreWebView2Settings3 = {0xfdb5ab74, 0xaf33, 0x4854, {0x84, 0xf0, 0x0a, 0x63, 0x1d, 0xeb, 0x5e, 0xba}};
struct ICoreWebView2Settings3 : ICoreWebView2Settings2 {
    virtual HRESULT STDMETHODCALLTYPE AreBrowserAcceleratorKeysEnabled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetAreBrowserAcceleratorKeysEnabled(BOOL) = 0;
};
static const GUID IID_ICoreWebView2Controller = {0x4d00c0d1, 0x9434, 0x4eb6, {0x80, 0x78, 0x86, 0x97, 0xa5, 0x60, 0x33, 0x4f}};
struct ICoreWebView2Controller : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE IsVisible(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetIsVisible(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE Bounds(RECT*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetBounds(RECT) = 0;
    virtual HRESULT STDMETHODCALLTYPE ZoomFactor(double*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetZoomFactor(double) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_ZoomFactorChanged(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_ZoomFactorChanged(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetBoundsAndZoomFactor(RECT, double) = 0;
    virtual HRESULT STDMETHODCALLTYPE MoveFocus(int) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_MoveFocusRequested(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_MoveFocusRequested(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_GotFocus(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_GotFocus(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_LostFocus(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_LostFocus(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_AcceleratorKeyPressed(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_AcceleratorKeyPressed(INT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE ParentWindow(HWND*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetParentWindow(HWND) = 0;
    virtual HRESULT STDMETHODCALLTYPE NotifyParentWindowPositionChanged() = 0;
    virtual HRESULT STDMETHODCALLTYPE Close() = 0;
    virtual HRESULT STDMETHODCALLTYPE CoreWebView2(void**) = 0;
};
static const GUID IID_ICoreWebView2Controller2 = {0xc979903e, 0xd4ca, 0x4228, {0x92, 0xeb, 0x47, 0xee, 0x3f, 0xa9, 0x6e, 0xab}};
struct ICoreWebView2Controller2 : ICoreWebView2Controller {
    virtual HRESULT STDMETHODCALLTYPE DefaultBackgroundColor(WVColor*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetDefaultBackgroundColor(WVColor) = 0;
};
static const GUID IID_ICoreWebView2CompositionController = {0x3df9b733, 0xb9ae, 0x4a15, {0x86, 0xb4, 0xeb, 0x9e, 0xe9, 0x82, 0x64, 0x69}};
struct ICoreWebView2CompositionController : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE RootVisualTarget(void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetRootVisualTarget(void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SendMouseInput(int, int, UINT32, POINT) = 0;
    virtual HRESULT STDMETHODCALLTYPE SendPointerInput(int, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Cursor(HCURSOR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SystemCursorId(UINT32*) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_CursorChanged(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_CursorChanged(INT64) = 0;
};
static const GUID IID_ICoreWebView2Environment = {0xb96d755e, 0x0319, 0x4e92, {0xa2, 0x96, 0x23, 0x43, 0x6f, 0x46, 0xa1, 0xfc}};
struct ICoreWebView2Environment : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE CreateCoreWebView2Controller(HWND, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE CreateWebResourceResponse(void*, INT32, LPCWSTR, LPCWSTR, void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE BrowserVersionString(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_NewBrowserVersionAvailable(void*, INT64*) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_NewBrowserVersionAvailable(INT64) = 0;
};
static const GUID IID_ICoreWebView2Environment2 = {0x41f3632b, 0x5ef4, 0x404f, {0xad, 0x82, 0x2d, 0x60, 0x6c, 0x5a, 0x9a, 0x21}};
struct ICoreWebView2Environment2 : ICoreWebView2Environment {
    virtual HRESULT STDMETHODCALLTYPE CreateWebResourceRequest(LPCWSTR, LPCWSTR, void*, LPCWSTR, void**) = 0;
};
static const GUID IID_ICoreWebView2Environment3 = {0x80a22ae3, 0xbe7c, 0x4ce2, {0xaf, 0xe1, 0x5a, 0x50, 0x05, 0x6c, 0xde, 0xeb}};
struct ICoreWebView2Environment3 : ICoreWebView2Environment2 {
    virtual HRESULT STDMETHODCALLTYPE CreateCoreWebView2CompositionController(HWND, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE CreateCoreWebView2PointerInfo(void**) = 0;
};
static const GUID IID_ICoreWebView2NewWindowRequestedEventArgs = {0x34acb11c, 0xfc37, 0x4418, {0x91, 0x32, 0xf9, 0xc2, 0x1d, 0x1e, 0xaf, 0xb9}};
struct ICoreWebView2NewWindowRequestedEventArgs : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE Uri(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetNewWindow(void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE NewWindow(void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetHandled(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE Handled(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsUserInitiated(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetDeferral(void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE WindowFeatures(void**) = 0;
};
static const GUID IID_ICoreWebView2PermissionRequestedEventArgs = {0x973ae2ef, 0xff18, 0x4894, {0x8f, 0xb2, 0x3c, 0x75, 0x8f, 0x04, 0x68, 0x10}};
struct ICoreWebView2PermissionRequestedEventArgs : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE Uri(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE PermissionKind(int*) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsUserInitiated(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE State(int*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetState(int) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetDeferral(void**) = 0;
};
static const GUID IID_ICoreWebView2WebMessageReceivedEventArgs = {0x0f99a40c, 0xe962, 0x4207, {0x9e, 0x92, 0xe3, 0xd5, 0x42, 0xef, 0xf8, 0x49}};
struct ICoreWebView2WebMessageReceivedEventArgs : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE Source(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE WebMessageAsJson(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryGetWebMessageAsString(LPWSTR*) = 0;
};
static const GUID IID_ICoreWebView2ProcessFailedEventArgs = {0x8155a9a4, 0x1474, 0x4a86, {0x8c, 0xae, 0x15, 0x1b, 0x0f, 0xa6, 0xb8, 0xca}};
struct ICoreWebView2ProcessFailedEventArgs : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE ProcessFailedKind(int*) = 0;
};
static const GUID IID_ICoreWebView2NavigationStartingEventArgs = {0x5b495469, 0xe119, 0x438a, {0x9b, 0x18, 0x76, 0x04, 0xf2, 0x5f, 0x2e, 0x49}};
struct ICoreWebView2NavigationStartingEventArgs : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE Uri(LPWSTR*) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsUserInitiated(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsRedirected(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE RequestHeaders(void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE Cancel(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetCancel(BOOL) = 0;
    virtual HRESULT STDMETHODCALLTYPE NavigationId(UINT64*) = 0;
};
static const GUID IID_ICoreWebView2WindowFeatures = {0x5eaf559f, 0xb46e, 0x4397, {0x88, 0x60, 0xe4, 0x22, 0xf2, 0x87, 0xff, 0x1e}};
struct ICoreWebView2WindowFeatures : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE HasPosition(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE HasSize(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Left(UINT32*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Top(UINT32*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Height(UINT32*) = 0;
    virtual HRESULT STDMETHODCALLTYPE Width(UINT32*) = 0;
    virtual HRESULT STDMETHODCALLTYPE ShouldDisplayMenuBar(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE ShouldDisplayStatus(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE ShouldDisplayToolbar(BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE ShouldDisplayScrollBars(BOOL*) = 0;
};
static const GUID IID_ICoreWebView2Deferral = {0xc10e7f7b, 0xb585, 0x46f0, {0xa6, 0x23, 0x8b, 0xef, 0xbf, 0x3e, 0x4e, 0xe0}};
struct ICoreWebView2Deferral : IUnknown {
    virtual HRESULT STDMETHODCALLTYPE Complete() = 0;
};
static const GUID IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler = {0x4e8a3389, 0xc9d8, 0x4bd2, {0xb6, 0xb5, 0x12, 0x4f, 0xee, 0x6c, 0xc1, 0x4d}};   // Invoke(/*?HRESULT*/void*, void*)
static const GUID IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler = {0x6c4819f3, 0xc9b7, 0x4260, {0x81, 0x27, 0xc9, 0xf5, 0xbd, 0xe7, 0xf6, 0x8c}};   // Invoke(/*?HRESULT*/void*, void*)
static const GUID IID_ICoreWebView2CreateCoreWebView2CompositionControllerCompletedHandler = {0x02fab84b, 0x1428, 0x4fb7, {0xad, 0x45, 0x1b, 0x2e, 0x64, 0x73, 0x61, 0x84}};   // Invoke(/*?HRESULT*/void*, void*)
static const GUID IID_ICoreWebView2NewWindowRequestedEventHandler = {0xd4c185fe, 0xc81c, 0x4989, {0x97, 0xaf, 0x2d, 0x3f, 0xa7, 0xab, 0x56, 0x51}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2PermissionRequestedEventHandler = {0x15e1c6a3, 0xc72a, 0x4df3, {0x91, 0xd7, 0xd0, 0x97, 0xfb, 0xec, 0x6b, 0xfd}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2WebMessageReceivedEventHandler = {0x57213f19, 0x00e6, 0x49fa, {0x8e, 0x07, 0x89, 0x8e, 0xa0, 0x1e, 0xcb, 0xd2}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2DocumentTitleChangedEventHandler = {0xf5f2b923, 0x953e, 0x4042, {0x9f, 0x95, 0xf3, 0xa1, 0x18, 0xe1, 0xaf, 0xd4}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2WindowCloseRequestedEventHandler = {0x5c19e9e0, 0x092f, 0x486b, {0xaf, 0xfa, 0xca, 0x82, 0x31, 0x91, 0x30, 0x39}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2ProcessFailedEventHandler = {0x79e0aea4, 0x990b, 0x42d9, {0xaa, 0x1d, 0x0f, 0xcc, 0x2e, 0x5b, 0xc7, 0xf1}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2CursorChangedEventHandler = {0x9da43ccc, 0x26e1, 0x4dad, {0xb5, 0x6c, 0xd8, 0x96, 0x1c, 0x94, 0xc5, 0x71}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2NavigationCompletedEventHandler = {0xd33a35bf, 0x1c49, 0x4f98, {0x93, 0xab, 0x00, 0x6e, 0x05, 0x33, 0xfe, 0x1c}};   // Invoke(void*, void*)
static const GUID IID_ICoreWebView2ContainsFullScreenElementChangedEventHandler = {0xe45d98b1, 0xafef, 0x45be, {0x8b, 0xaf, 0x6c, 0x77, 0x28, 0x86, 0x7f, 0x73}};   // Invoke(void*, void*)
