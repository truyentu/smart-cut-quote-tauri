"""Read-only Pillow/GDI capture restricted to the user-selected SmartCut window.

No app launching, input, activation, settings changes, or full-screen output.
Requires fresh native-selection.json from official Computer Use inventory.
"""
import ctypes as C
from ctypes import wintypes as W
import argparse, datetime, hashlib, json, os, pathlib, sys, time, uuid
from PIL import ImageGrab, ImageStat

PROJECT_ROOT = pathlib.Path(__file__).resolve().parents[1]
ALLOWED = str(PROJECT_ROOT / 'smart-cut-quote/src-tauri/target/debug/smart-cut-quote.exe')
ALLOWED_TITLE = 'SmartCut - A product of T2N Group'
U = C.WinDLL('user32', use_last_error=True)
K = C.WinDLL('kernel32', use_last_error=True)
D = C.WinDLL('dwmapi', use_last_error=True)
CALLBACK = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
def api(lib, name, restype, *args):
    fn = getattr(lib, name); fn.restype = restype; fn.argtypes = list(args); return fn
api(U,'EnumWindows',W.BOOL,CALLBACK,W.LPARAM)
api(U,'IsWindow',W.BOOL,W.HWND)
api(U,'IsWindowVisible',W.BOOL,W.HWND)
api(U,'IsIconic',W.BOOL,W.HWND)
api(U,'GetWindowThreadProcessId',W.DWORD,W.HWND,C.POINTER(W.DWORD))
api(U,'GetWindowTextLengthW',C.c_int,W.HWND)
api(U,'GetWindowTextW',C.c_int,W.HWND,W.LPWSTR,C.c_int)
api(U,'GetClientRect',W.BOOL,W.HWND,C.POINTER(W.RECT))
api(U,'GetWindowRect',W.BOOL,W.HWND,C.POINTER(W.RECT))
api(U,'ClientToScreen',W.BOOL,W.HWND,C.POINTER(W.POINT))
api(U,'GetForegroundWindow',W.HWND)
api(U,'GetAncestor',W.HWND,W.HWND,W.UINT)
api(U,'GetTopWindow',W.HWND,W.HWND)
api(U,'GetWindow',W.HWND,W.HWND,W.UINT)
api(U,'GetDpiForWindow',W.UINT,W.HWND)
api(U,'GetSystemMetrics',C.c_int,C.c_int)
api(U,'WindowFromPoint',W.HWND,W.POINT)
api(U,'GetClassNameW',C.c_int,W.HWND,W.LPWSTR,C.c_int)
api(U,'GetWindowLongPtrW',C.c_ssize_t,W.HWND,C.c_int)
api(U,'GetLayeredWindowAttributes',W.BOOL,W.HWND,C.POINTER(W.DWORD),C.POINTER(W.BYTE),C.POINTER(W.DWORD))
api(U,'SetProcessDpiAwarenessContext',W.BOOL,C.c_void_p)
api(K,'OpenProcess',W.HANDLE,W.DWORD,W.BOOL,W.DWORD)
api(K,'QueryFullProcessImageNameW',W.BOOL,W.HANDLE,W.DWORD,W.LPWSTR,C.POINTER(W.DWORD))
api(K,'CloseHandle',W.BOOL,W.HANDLE)
api(D,'DwmGetWindowAttribute',C.c_long,W.HWND,W.DWORD,C.c_void_p,W.DWORD)

def require(condition, reason):
    if not condition: raise RuntimeError(reason)
def normalized(path): return os.path.normcase(os.path.normpath(path))
def title(hwnd):
    n=U.GetWindowTextLengthW(hwnd); text=C.create_unicode_buffer(n+1)
    U.GetWindowTextW(hwnd,text,n+1); return text.value
def identity(hwnd):
    pid=W.DWORD(); U.GetWindowThreadProcessId(hwnd,C.byref(pid))
    handle=K.OpenProcess(0x1000,False,pid.value)
    if not handle: return None
    try:
        text=C.create_unicode_buffer(32768); length=W.DWORD(len(text))
        if not K.QueryFullProcessImageNameW(handle,0,text,C.byref(length)): return None
        return {'pid':pid.value,'executable':text.value}
    finally: K.CloseHandle(handle)
def rect(hwnd, client=False):
    r=W.RECT(); require((U.GetClientRect if client else U.GetWindowRect)(hwnd,C.byref(r)),'RECT_UNAVAILABLE')
    if client:
        a=W.POINT(r.left,r.top); b=W.POINT(r.right,r.bottom)
        require(U.ClientToScreen(hwnd,C.byref(a)) and U.ClientToScreen(hwnd,C.byref(b)),'CLIENT_MAPPING_UNAVAILABLE')
        return [a.x,a.y,b.x,b.y]
    return [r.left,r.top,r.right,r.bottom]
def frame(hwnd):
    r=W.RECT()
    if D.DwmGetWindowAttribute(hwnd,9,C.byref(r),C.sizeof(r))==0:
        return [r.left,r.top,r.right,r.bottom]
    return rect(hwnd)
def cloaked(hwnd):
    value=W.DWORD()
    return D.DwmGetWindowAttribute(hwnd,14,C.byref(value),C.sizeof(value))==0 and bool(value.value)
def intersection(a,b):
    return max(a[0],b[0])<min(a[2],b[2]) and max(a[1],b[1])<min(a[3],b[3])
def window_metadata(hwnd):
    cls=C.create_unicode_buffer(256); U.GetClassNameW(hwnd,cls,len(cls))
    color=W.DWORD(); alpha=W.BYTE(); flags=W.DWORD()
    has_alpha=bool(U.GetLayeredWindowAttributes(hwnd,C.byref(color),C.byref(alpha),C.byref(flags)))
    return {'hwnd':int(hwnd),'class':cls.value,'title':title(hwnd),'frame':frame(hwnd),'style_ex':hex(U.GetWindowLongPtrW(hwnd,-20)), 'layered_attributes_available':has_alpha,'layered_alpha':alpha.value if has_alpha else None,'layered_flags':flags.value if has_alpha else None,'layered_color_key':color.value if has_alpha else None,'identity':identity(hwnd)}
def known_tool_indicator(meta):
    # Exact observed host indicator only. Keep it visible; do not change any window property.
    executable=normalized((meta.get('identity') or {}).get('executable',''))
    host_root=normalized(str(pathlib.Path.home()/'AppData/Local/OpenAI/Codex/runtimes/cua_node'))+os.sep
    suffix=normalized(r'node_modules\@oai\sky\bin\windows\codex-computer-use.exe')
    return (meta.get('class')=='CodexComputerUseCursorOverlay'
            and executable.startswith(host_root) and executable.endswith(os.sep+suffix)
            and int(meta.get('style_ex','0'),16)&0x080800A8==0x080800A8
            and meta.get('layered_attributes_available') is True
            and meta.get('layered_flags',0)&1==1)
def validate_selection(selection):
    app = selection.get('app', '')
    require(app.startswith('process:') and normalized(app.removeprefix('process:')) == normalized(ALLOWED), 'NATIVE_SELECTION_EXE_MISMATCH')
    require(selection.get('title') == ALLOWED_TITLE, 'NATIVE_SELECTION_TITLE_MISMATCH')

def validate_age(age):
    require(0 <= age <= 120, 'STALE_NATIVE_SELECTION')

def validate_output_dir(output_dir):
    output_dir = pathlib.Path(output_dir).resolve()
    require(output_dir.is_relative_to(PROJECT_ROOT / 'debug_output'), 'OUTPUT_OUTSIDE_EVIDENCE')
    return output_dir

def unique_target(matches):
    require(len(matches) == 1, f'TARGET_NOT_UNIQUE: {len(matches)} windows')
    return matches[0]

def selected_target(matches, selected_id):
    # Pin the exact official returned selection, including when a second
    # SmartCut instance is retained with an unsaved test draft.
    require(type(selected_id) is int and selected_id > 0, 'NATIVE_SELECTION_ID_INVALID')
    return unique_target([hwnd for hwnd in matches if hwnd == selected_id])

def find_target(selection):
    validate_selection(selection)
    matches=[]
    @CALLBACK
    def collect(hwnd,_):
        info=identity(hwnd)
        if info and normalized(info['executable'])==normalized(ALLOWED) and U.IsWindowVisible(hwnd):
            if ' '.join(title(hwnd).split())==' '.join(selection['title'].split()): matches.append(int(hwnd))
        return True
    require(U.EnumWindows(collect,0),'ENUM_WINDOWS_FAILED')
    return selected_target(matches, selection.get('id'))
def occlusion(hwnd, bounds):
    above=U.GetTopWindow(None); visited=set(); blockers=[]; indicators=[]; found=False
    while above and int(above) not in visited and len(visited)<4096:
        visited.add(int(above))
        if int(above)==hwnd: found=True; break
        if U.IsWindowVisible(above) and not U.IsIconic(above) and not cloaked(above):
            try:
                if intersection(bounds,frame(above)):
                    meta=window_metadata(above)
                    if known_tool_indicator(meta): indicators.append(meta)
                    else: blockers.append(int(above))
            except RuntimeError: blockers.append(int(above))
        above=U.GetWindow(above,2)
    require(found,'TARGET_NOT_IN_Z_ORDER')
    require(not blockers,'OCCLUDED_BY_WINDOWS: '+json.dumps([window_metadata(h) for h in blockers],ensure_ascii=False))
    for row in range(9):
        for col in range(9):
            x=bounds[0]+int((bounds[2]-bounds[0]-1)*(col+0.5)/9)
            y=bounds[1]+int((bounds[3]-bounds[1]-1)*(row+0.5)/9)
            hit=U.WindowFromPoint(W.POINT(x,y))
            require(hit and int(U.GetAncestor(hit,2) or hit)==hwnd,'FOREIGN_HIT_TARGET')
    return {'overlapping_foreign_windows':0,'hit_points_checked':81,'known_transparent_tool_indicators':indicators,'indicator_policy':'Leave visible; full-screen transparent bounds do not mean full-screen opaque occlusion. Native tool cursor/status markings may appear in screenshot.'}
def snapshot(hwnd):
    require(U.IsWindow(hwnd),'STALE_WINDOW')
    info=identity(hwnd); require(info and normalized(info['executable'])==normalized(ALLOWED),'EXE_IDENTITY_CHANGED')
    require(U.IsWindowVisible(hwnd),'WINDOW_NOT_VISIBLE')
    require(not U.IsIconic(hwnd),'WINDOW_MINIMIZED')
    require(not cloaked(hwnd),'WINDOW_CLOAKED')
    foreground=U.GetForegroundWindow()
    require(foreground and int(U.GetAncestor(foreground,2) or foreground)==hwnd,'TARGET_NOT_FOREGROUND')
    bounds=rect(hwnd,client=True)
    require(bounds[2]>bounds[0] and bounds[3]>bounds[1],'EMPTY_CAPTURE_BOUNDS')
    virtual=[U.GetSystemMetrics(i) for i in (76,77,78,79)]
    require(bounds[0]>=virtual[0] and bounds[1]>=virtual[1] and bounds[2]<=virtual[0]+virtual[2] and bounds[3]<=virtual[1]+virtual[3],'WINDOW_PARTLY_OFFSCREEN')
    visibility=occlusion(hwnd,bounds)
    return {**info,'hwnd':hwnd,'title':title(hwnd),'executable_sha256':hashlib.sha256(pathlib.Path(ALLOWED).read_bytes()).hexdigest(),'window_rect':rect(hwnd),'client_screen_rect':bounds,'dpi':U.GetDpiForWindow(hwnd),'foreground_hwnd':int(foreground),'visible':True,'minimized':False,'cloaked':False,'virtual_screen':virtual,'occlusion_checks':visibility}
def parse_output_dir(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', required=True,
                        help='Project evidence directory containing fresh native-selection.json')
    return validate_output_dir(pathlib.Path(parser.parse_args(argv).output_dir).expanduser())

def capture(output_dir):
    output_dir = validate_output_dir(output_dir)
    # Process-local DPI awareness only; this does not change Windows display settings.
    awareness=bool(U.SetProcessDpiAwarenessContext(C.c_void_p(-4)))
    selection_path=output_dir/'native-selection.json'
    selection=json.loads(selection_path.read_text(encoding='utf-8'))
    age=time.time()-selection_path.stat().st_mtime
    validate_age(age)
    hwnd=find_target(selection)
    started=time.monotonic(); before=snapshot(hwnd)
    image=ImageGrab.grab(bbox=tuple(before['client_screen_rect']),all_screens=True,include_layered_windows=True)
    after=snapshot(hwnd)
    require(before==after,'WINDOW_CHANGED_DURING_CAPTURE')
    elapsed=time.monotonic()-started; require(elapsed<=5,'CAPTURE_TOO_SLOW_FOR_FRESHNESS')
    now=datetime.datetime.now(datetime.timezone.utc)
    stem=now.strftime('%Y%m%dT%H%M%S')+'-'+uuid.uuid4().hex[:8]
    target=output_dir/(stem+'.png'); require(not target.exists(),'OUTPUT_EXISTS')
    output_dir.mkdir(parents=True,exist_ok=True); image.save(target)
    report={'status':'CAPTURED_NOT_YET_VISUALLY_INSPECTED','timestamp_utc':now.isoformat(),'method':'Pillow ImageGrab.grab foreground desktop GDI/BitBlt; client-area crop','capture_only':True,'input_actions':0,'native_selection':selection,'window':before,'image':{'path':str(target),'width':image.width,'height':image.height,'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'stddev_rgb':ImageStat.Stat(image).stddev},'dpi_awareness_set_for_capture_process':awareness,'duration_seconds':elapsed,'scope_limitations':['Foreground unobstructed SmartCut client only','Minimized, occluded, other DPI/monitor and interaction remain unverified'],'model_visual_inspection':'NOT_RECORDED'}
    target.with_suffix('.png.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False,indent=2))
if __name__=='__main__':
    try: capture(parse_output_dir())
    except Exception as error:
        print(json.dumps({'status':'BLOCKED','error':str(error),'screenshot_saved':False,'input_actions':0},ensure_ascii=False))
        sys.exit(2)
