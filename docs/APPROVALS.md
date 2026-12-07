# UI approval registry

Design approval is separate from implementation tests and hardware authorization.

<!-- INSPIRE_TABLE_START -->
| ID | Screen | UI | Functions | Active baseline |
| --- | --- | --- | --- | --- |
| CAD-WORKSPACE | SmartCut Mini CAD 2D - B01 - Main UI | APPROVED | NOT_REVIEWED | CAD-WORKSPACE-B01-MAIN-R2 |
| CAD-FILE-SESSION | File/session workflow B02 (packaging links) | APPROVED | APPROVED | CAD-FILE-SESSION-B02 |
| CAD-SELECTION-SNAP-UNDO | Selection / Snap / Undo B01 | APPROVED | APPROVED | CAD-SELECTION-SNAP-UNDO-B01 |
| CAD-DRAW | Draw B01 — Line / Polyline / Circle / Rectangle | APPROVED | APPROVED | CAD-DRAW-B01 |
| CAD-MODIFY | Modify B01 — Move / Copy / Trim / Extend / Offset | APPROVED | APPROVED | CAD-MODIFY-B01 |
| CAD-LAYERS-PROPERTIES | Layers/Properties B01 | APPROVED | APPROVED | CAD-LAYERS-PROPERTIES-B01 |
| CAD-DRAW-CURVES | Draw Curves B01 — Arc 3P / Circle 2P-3P | APPROVED | APPROVED | CAD-DRAW-CURVES-B01 |
| CAD-MODIFY-TRANSFORMS | Modify Transform B01 - approval encoding repair R2 | APPROVED | APPROVED | CAD-MODIFY-TRANSFORMS-B01-R2 |
| CAD-LAYERS-ADVANCED | Layers/Properties Advanced B01 | APPROVED | APPROVED | CAD-LAYERS-ADVANCED-B01 |
| CAD-PRECISION-UX | Precision & Speed UX B01 | APPROVED | APPROVED | CAD-PRECISION-UX-B01 |
| CAD-MODIFY-CLEANUP | Modify, Inquiry & CNC Cleanup B01 | APPROVED | APPROVED | CAD-MODIFY-CLEANUP-B01 |
| CAD-PATTERN-DRAW | Pattern & Extended Draw B01 | APPROVED | APPROVED | CAD-PATTERN-DRAW-B01 |
| CAD-ANNOTATE-BLOCKS-PLOT | Annotations, Blocks, Purge & Plot B01 | APPROVED | APPROVED | CAD-ANNOTATE-BLOCKS-PLOT-B01 |
| CAD-WORKFLOW-COMPLETION | Workflow Completion & Gap Closure B01 | APPROVED | APPROVED | CAD-WORKFLOW-COMPLETION-B01 |
<!-- INSPIRE_TABLE_END -->

<!-- APPROVAL_REGISTRY -->
```json
{
  "schema_version": 1,
  "baseline_format": "inspire-1",
  "authority": "APPROVALS.md",
  "approval_is_not_implementation_test": true,
  "screens": [
    {
      "id": "CAD-WORKSPACE",
      "name": "SmartCut Mini CAD 2D - B01 - Main UI",
      "layout": "APPROVED",
      "functions": "NOT_REVIEWED",
      "baseline_id": "CAD-WORKSPACE-B01-MAIN-R2",
      "baseline": "approved/CAD-WORKSPACE/B01-MAIN-R2/BASELINE.json",
      "manifest_sha256": "3821B4EE64790FE982FF8DBD0F558277A38D92D69F20DA3090FDBA85953E1844",
      "approved_function_ids": [],
      "unreviewed_function_ids": [
        "F-OPEN",
        "F-TABS",
        "F-SELECT",
        "F-LINE",
        "F-MOVE",
        "F-COPY",
        "F-TRIM",
        "F-EXTEND",
        "F-OFFSET",
        "F-LAYERS",
        "F-PROPERTIES",
        "F-UNDO",
        "F-REDO",
        "F-SNAP",
        "F-SAVE",
        "F-CANCEL"
      ],
      "draft": "drafts/mini-cad-2d/review/B01/REVIEW.html",
      "draft_review": "NOT_REVIEWED"
    },
    {
      "id": "CAD-FILE-SESSION",
      "name": "File/session workflow B02 (packaging links)",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-FILE-SESSION-B02",
      "baseline": "approved/CAD-FILE-SESSION/B02/BASELINE.json",
      "manifest_sha256": "76A99672FC5C880ABE25247CF459CD97BC0A40CC6DD051A55F5B1ED5A7E77C58",
      "approved_function_ids": [
        "F-OPEN",
        "F-INVENTORY",
        "F-TABS",
        "F-SAVE",
        "F-SAVE-AS",
        "F-CANCEL"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-file-session/review/B02/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-SELECTION-SNAP-UNDO",
      "name": "Selection / Snap / Undo B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-SELECTION-SNAP-UNDO-B01",
      "baseline": "approved/CAD-SELECTION-SNAP-UNDO/B01/BASELINE.json",
      "manifest_sha256": "76719A521BD6ED244BAFD2D53FD0F6DC8B5CB53B90D0A11F7CEE3C9C061A7C3F",
      "approved_function_ids": [
        "F-SELECT",
        "F-SNAP",
        "F-POINT-INPUT",
        "F-UNDO",
        "F-REDO",
        "F-CANCEL"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-selection-snap-undo/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-DRAW",
      "name": "Draw B01 — Line / Polyline / Circle / Rectangle",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-DRAW-B01",
      "baseline": "approved/CAD-DRAW/B01/BASELINE.json",
      "manifest_sha256": "C270ED6918CFF2156CAE1B42E98A621E20A48CA4AC2BDEA6C220177AE0F8483C",
      "approved_function_ids": [
        "F-LINE",
        "F-PLINE",
        "F-CIRCLE",
        "F-RECTANG",
        "F-DRAW-INPUT",
        "F-DRAW-LIFECYCLE"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-draw/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-MODIFY",
      "name": "Modify B01 — Move / Copy / Trim / Extend / Offset",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-MODIFY-B01",
      "baseline": "approved/CAD-MODIFY/B01/BASELINE.json",
      "manifest_sha256": "A2DA683B0BAB7DB3318EFFC24723505E54E93CA6D8338C6B4270FC8AF8AD0A9E",
      "approved_function_ids": [
        "F-MOVE",
        "F-COPY",
        "F-TRIM",
        "F-EXTEND",
        "F-OFFSET",
        "F-MODIFY-LIFECYCLE"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-modify/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-LAYERS-PROPERTIES",
      "name": "Layers/Properties B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-LAYERS-PROPERTIES-B01",
      "baseline": "approved/CAD-LAYERS-PROPERTIES/B01/BASELINE.json",
      "manifest_sha256": "D2C0768BBC3EF07F985F9DDFE245F292D0C6A22ED5430D06DFBFD9E116F87AAC",
      "approved_function_ids": [
        "F-LAYER-MANAGER",
        "F-LAYER-CURRENT",
        "F-LAYER-STATE",
        "F-LAYER-STYLE",
        "F-PROPERTIES",
        "F-STYLE-INHERITANCE",
        "F-LP-LIFECYCLE"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-layers-properties/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-DRAW-CURVES",
      "name": "Draw Curves B01 — Arc 3P / Circle 2P-3P",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-DRAW-CURVES-B01",
      "baseline": "approved/CAD-DRAW-CURVES/B01/BASELINE.json",
      "manifest_sha256": "02A97C1A8DCD93952C1DFAEC38FDBAE8BE63A4254D9C148EE0F9887D9F33EE44",
      "approved_function_ids": [
        "F-ARC-3P",
        "F-CIRCLE-2P",
        "F-CIRCLE-3P",
        "F-CURVE-INPUT",
        "F-CURVE-LIFECYCLE"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-draw-advanced/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-MODIFY-TRANSFORMS",
      "name": "Modify Transform B01 - approval encoding repair R2",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-MODIFY-TRANSFORMS-B01-R2",
      "baseline": "approved/CAD-MODIFY-TRANSFORMS/B01-R2/BASELINE.json",
      "manifest_sha256": "CD456FEA12177A18C67F84303B9A112F31DC63FE893EF97A6279A8EA59122049",
      "approved_function_ids": [
        "F-ROTATE-ANGLE",
        "F-MIRROR-AXIS",
        "F-SCALE-UNIFORM",
        "F-TRANSFORM-ELIGIBILITY",
        "F-TRANSFORM-LIFECYCLE"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-modify-advanced/review/B01-R2/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-LAYERS-ADVANCED",
      "name": "Layers/Properties Advanced B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-LAYERS-ADVANCED-B01",
      "baseline": "approved/CAD-LAYERS-ADVANCED/B01/BASELINE.json",
      "manifest_sha256": "1FD798FD32BD1783941AA118BAA7DF650065480F0E55B281E7401CAECC81831C",
      "approved_function_ids": [
        "F-LAYER-ISOLATE-VIEW",
        "F-MATCH-GENERAL",
        "F-PROPERTY-GEOMETRY",
        "F-ADVANCED-ELIGIBILITY",
        "F-ADVANCED-LIFECYCLE"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-layers-advanced/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-PRECISION-UX",
      "name": "Precision & Speed UX B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-PRECISION-UX-B01",
      "baseline": "approved/CAD-PRECISION-UX/B01/BASELINE.json",
      "manifest_sha256": "87A663526C496C8883FFCCBDCF7402563875CAC88C7AAB272B022F37893FD26A",
      "approved_function_ids": [
        "F-OSNAP-EXTENDED",
        "F-OTRACK-POLAR",
        "F-DIRECT-DISTANCE-REPEAT",
        "F-GRIPS-DIRECT",
        "F-DYNAMIC-HUD-ALIASES",
        "F-PRECISION-UX-LIFECYCLE"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-precision-ux/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-MODIFY-CLEANUP",
      "name": "Modify, Inquiry & CNC Cleanup B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-MODIFY-CLEANUP-B01",
      "baseline": "approved/CAD-MODIFY-CLEANUP/B01/BASELINE.json",
      "manifest_sha256": "4F997ECCA55AFD5357A2D5E2821FE7BEEFF84AA19D0AC71810A3B3AD10FE5304",
      "approved_function_ids": [
        "F-FILLET-CORNER",
        "F-CHAMFER-BEVEL",
        "F-STRETCH-CROSSING",
        "F-POLYLINE-JOIN-EXPLODE",
        "F-BREAK-LENGTHEN-CURVES",
        "F-INQUIRY-MEASURE",
        "F-CNC-OVERKILL-CLEANUP"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-modify-cleanup/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-PATTERN-DRAW",
      "name": "Pattern & Extended Draw B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-PATTERN-DRAW-B01",
      "baseline": "approved/CAD-PATTERN-DRAW/B01/BASELINE.json",
      "manifest_sha256": "3C712DA0BA1A865D40BD05C43B5A258BA6E7E96AAACEA5501FFD859B9A08E2E3",
      "approved_function_ids": [
        "F-ARRAY-RECT",
        "F-ARRAY-POLAR",
        "F-POLYGON-REGULAR",
        "F-ELLIPSE-ANALYTIC",
        "F-SPLINE-FIT-CV",
        "F-PLINE-ARC-SLOT",
        "F-XLINE-RAY-CONSTRUCT"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-pattern-draw/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-ANNOTATE-BLOCKS-PLOT",
      "name": "Annotations, Blocks, Purge & Plot B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-ANNOTATE-BLOCKS-PLOT-B01",
      "baseline": "approved/CAD-ANNOTATE-BLOCKS-PLOT/B01/BASELINE.json",
      "manifest_sha256": "0AFD58FF0DAA035D5FFC1D68E31AD312E26ED648989D90FC1BCF1E7BBBF725D8",
      "approved_function_ids": [
        "F-TEXT-MTEXT-UNICODE",
        "F-DIMENSIONS-2D",
        "F-MLEADER-CALLOUT",
        "F-HATCH-ISLANDS",
        "F-BLOCK-INSERT-EXPLODE",
        "F-PURGE-UNITS",
        "F-PLOT-EXPORTPDF"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-annotate-blocks-plot/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    },
    {
      "id": "CAD-WORKFLOW-COMPLETION",
      "name": "Workflow Completion & Gap Closure B01",
      "layout": "APPROVED",
      "functions": "APPROVED",
      "baseline_id": "CAD-WORKFLOW-COMPLETION-B01",
      "baseline": "approved/CAD-WORKFLOW-COMPLETION/B01/BASELINE.json",
      "manifest_sha256": "8318635EF953BEFF1E6F3F223D2B023A3B3206759951F9FD4A0D769A80D419DB",
      "approved_function_ids": [
        "F-CURVES-MECH-MODES",
        "F-REFERENCE-ALIGN-TRANSFORMS",
        "F-CROSS-ENTITY-MIRRTEXT",
        "F-PLINE-VERTEX-FENCE",
        "F-BOUNDARY-CONTOUR",
        "F-CLIPBOARD-MULTITAB",
        "F-SELECTSIMILAR-CENTER-DIMCHAIN",
        "F-FORGIVING-DXF-ACI-LTYPES"
      ],
      "unreviewed_function_ids": [],
      "draft": "drafts/mini-cad-workflow-completion/review/B01/REVIEW.html",
      "draft_review": "APPROVED"
    }
  ],
  "history": [
    {
      "screen": "CAD-WORKSPACE",
      "baseline_id": "CAD-WORKSPACE-B01-MAIN",
      "date": "2026-11-14",
      "quote": "ok,??ng ?,duy?t ph?n UI ch?nh,theo skill inspire c?n t?o th? m?c approved tr??c ,sau ?? l? c?c ph?n ti?p tuv",
      "scope": "Duy?t UI ch?nh t? B01 ?? tr?nh b?y: b? c?c workspace, shell/navigation v? tr?, toolbar, tabs, canvas, Properties/Layers, command line v? status bar trong ?nh ready/selection. Ch? ch?t layout; kh?ng duy?t 16 function contracts, panel nh?p tham s? Move, h?p tho?i Save error/unsaved, destination screens ho?c backend/DWG/solver. ?nh subset gi? nguy?n bytes c?a B01."
    },
    {
      "screen": "CAD-WORKSPACE",
      "baseline_id": "CAD-WORKSPACE-B01-MAIN-R2",
      "date": "2026-11-14",
      "quote": "ok,đồng ý,duyệt phần UI chính,theo skill inspire cần tạo thư mục approved trước ,sau đó là các phần tiếp tuv",
      "scope": "Duyệt UI chính từ B01 đã trình bày: bố cục workspace, shell/navigation vị trí, toolbar, tabs, canvas, Properties/Layers, command line và status bar trong ảnh ready/selection. Chỉ chốt layout; không duyệt 16 function contracts, panel nhập tham số Move, hộp thoại Save error/unsaved, destination screens hoặc backend/DWG/solver. Ảnh subset giữ nguyên bytes của B01. R2 sửa lỗi encoding của bản ghi quyết định, không thay thiết kế hay mở rộng phạm vi duyệt."
    },
    {
      "screen": "CAD-FILE-SESSION",
      "baseline_id": "CAD-FILE-SESSION-B02",
      "date": "2026-11-14",
      "quote": "ok,duyệt ,tiếp tục **Selection/Snap/Undo → Draw → Modify → Layers/Properties**.",
      "scope": "Duyệt gói File/session B02 vừa trình: layout 12 variant và sáu action contracts F-OPEN, F-INVENTORY, F-TABS, F-SAVE, F-SAVE-AS, F-CANCEL trong phạm vi SPEC và giới hạn demo đã công bố. Các quy tắc target được duyệt làm thiết kế; không phải xác nhận native picker, keyboard parity, DWG read/write/preservation, filesystem atomic replace, backend hoặc production implementation đã hoạt động. Main UI giữ baseline riêng. Cho phép tiếp tục dựng/review riêng Selection/Snap/Undo, Draw, Modify, Layers/Properties; chưa duyệt các bytes/workflow mới này."
    },
    {
      "screen": "CAD-SELECTION-SNAP-UNDO",
      "baseline_id": "CAD-SELECTION-SNAP-UNDO-B01",
      "date": "2026-11-14",
      "quote": "approved,tiếp tục **Draw → Modify → Layers/Properties**, từng workflow riêng.",
      "scope": "Duyệt gói Selection/Snap/Undo B01 vừa trình: layout 12 variant và sáu design action contracts F-SELECT, F-SNAP, F-POINT-INPUT, F-UNDO, F-REDO, F-CANCEL theo SPEC cùng giới hạn fixture/native verification đã công bố. Không xác nhận native gestures/keyboard/focus/zoom, generic hit/snap, hidden/frozen layer engine, DWG document+graph history hoặc production implementation đã đạt. Main UI và File/session giữ baseline riêng. Cho phép tiếp tục dựng/review riêng Draw, Modify, Layers/Properties; chưa duyệt các workflow/bytes mới đó."
    },
    {
      "screen": "CAD-DRAW",
      "baseline_id": "CAD-DRAW-B01",
      "date": "2026-11-14",
      "quote": "ok,duyệt,next step",
      "scope": "Duyệt gói Draw B01 vừa trình, layout 12 variant và sáu design contracts F-LINE, F-PLINE, F-CIRCLE, F-RECTANG, F-DRAW-INPUT, F-DRAW-LIFECYCLE theo SPEC và giới hạn fixture đã công bố. Bốn tool cơ bản: Line, Polyline đoạn thẳng, Circle tâm-bán kính, Rectangle hai góc; Arc/PLINE Arc-Width/Circle alternatives vẫn deferred. Không xác nhận native input/snap/layer/session integration, DWG document+graph/codec/preservation hoặc production implementation đã đạt. Main UI và các scope trước giữ baseline riêng. Tiếp tục dựng/review riêng Modify, rồi Layers/Properties; chưa duyệt các workflow mới này."
    },
    {
      "screen": "CAD-MODIFY",
      "baseline_id": "CAD-MODIFY-B01",
      "date": "2026-11-14",
      "quote": "duyệt và thực hiện tiếp tiếp tục **Draw → Modify → Layers/Properties**, từng workflow riêng.",
      "scope": "Duyệt Modify B01 vừa trình: 14 layouts và sáu design contracts F-MOVE, F-COPY, F-TRIM, F-EXTEND, F-OFFSET, F-MODIFY-LIFECYCLE trong SPEC cùng giới hạn fixture. Move/Copy LINE/CIRCLE/straight width-zero LWPOLYLINE; Trim/Extend LINE; Offset LINE/CIRCLE. Advanced Modify/curves/polyline offset vẫn deferred. Không xác nhận native input/precision/layer/session integration, DWG document+graph/codec/preservation hoặc runtime production/interoperability đã đạt. Draw và các baseline trước giữ nguyên. Cho phép tiếp tục dựng/review riêng Layers/Properties; chưa duyệt workflow mới này."
    },
    {
      "screen": "CAD-LAYERS-PROPERTIES",
      "baseline_id": "CAD-LAYERS-PROPERTIES-B01",
      "date": "2026-11-14",
      "quote": "ok,duyệt",
      "scope": "Duyệt Layers/Properties B01 vừa trình và đang mở trong IDE: 15 layouts và bảy design contracts F-LAYER-MANAGER, F-LAYER-CURRENT, F-LAYER-STATE, F-LAYER-STYLE, F-PROPERTIES, F-STYLE-INHERITANCE, F-LP-LIFECYCLE theo SPEC cùng giới hạn fixture đã công bố. Layer Manager create/rename/delete có guards, current/defaults/common/mixed, On/Freeze/Lock độc lập, style/ByLayer, Apply/Hủy và Undo/Redo. ByBlock hiện chỉ hiển thị/bảo toàn; block-owner resolver, layer 0/xref/viewport semantics và advanced properties vẫn deferred. Không xác nhận native input, source adapter/license/build, plotting, precision/layers/session/Draw/Modify integration, DWG document+graph/codec/preservation hoặc production/interoperability đã đạt. Các approved baseline trước giữ nguyên. Quyết định này chốt thiết kế đã review, không tự mở rộng thành triển khai backend/runtime hoặc các workflow chưa review."
    },
    {
      "screen": "CAD-DRAW-CURVES",
      "baseline_id": "CAD-DRAW-CURVES-B01",
      "date": "2026-11-14",
      "quote": "ok,duyệt,tiếp tục",
      "scope": "Duyệt Draw Curves B01 vừa được trình trong câu trả lời liền trước: chín layouts và năm contracts F-ARC-3P, F-CIRCLE-2P, F-CIRCLE-3P, F-CURVE-INPUT, F-CURVE-LIFECYCLE theo prepared SPEC và giới hạn fixture đã công bố. Bao gồm Arc 3P CW/CCW và major arc, Circle 2P/3P, preview/Back/Cancel, validation và Undo/Redo. Context IDE vẫn nêu Layers/Properties cũ đã approved; không lấy tab cũ làm scope duyệt mới. Không xác nhận native input/snap/layers/session integration, source build/port/license, native DWG/document+graph/codec/preservation hoặc interoperability đã đạt. Giữ nguyên các baseline trước. Cho phép tiếp tục thiết kế Modify nâng cao riêng rồi Layers/Properties nâng cao riêng; chưa duyệt các bytes/workflow mới đó và không chuyển sang triển khai runtime."
    },
    {
      "screen": "CAD-MODIFY-TRANSFORMS",
      "baseline_id": "CAD-MODIFY-TRANSFORMS-B01",
      "date": "2026-11-14",
      "quote": "ok,ch?t duy?t v? ti?p t?c **Layers/Properties n?ng cao** ri?ng",
      "scope": "Duy?t ??ng Modify Transform B01 v?a tr?nh: 12 layouts v? n?m contracts Rotate angle, Mirror hai ?i?m gi?/b? b?n g?c c? confirm, uniform Scale, eligibility v? lifecycle theo prepared SPEC. LINE/CIRCLE/ARC +Z/straight width-zero LWPOLYLINE; all-or-nothing rejection, preview/cancel/history. Kh?ng x?c nh?n native DWG/document+graph/codec/preservation, metadata, precision/layer/session adapter, upstream port/build/license ho?c AutoCAD AUDIT. Gi? c?c baseline c?; ti?p t?c thi?t k? Layers/Properties n?ng cao th?nh scope ri?ng, ch?a duy?t c?c bytes m?i v? ch?a tri?n khai runtime."
    },
    {
      "screen": "CAD-MODIFY-TRANSFORMS",
      "baseline_id": "CAD-MODIFY-TRANSFORMS-B01-R2",
      "date": "2026-11-14",
      "quote": "ok,chốt duyệt và tiếp tục **Layers/Properties nâng cao** riêng",
      "scope": "Duyệt Modify Transform B01 vừa trình: 12 layouts và năm contracts F-ROTATE-ANGLE, F-MIRROR-AXIS, F-SCALE-UNIFORM, F-TRANSFORM-ELIGIBILITY, F-TRANSFORM-LIFECYCLE theo prepared SPEC. Rotate góc, Mirror hai điểm giữ/bỏ bản gốc có confirm, uniform Scale; LINE/CIRCLE/ARC +Z/straight width-zero LWPOLYLINE. Revision R2 chỉ sửa lỗi encoding hồ sơ approval B01; UI, contracts, ảnh và SPEC giữ nguyên bytes đã review, không phải quyết định mới. Không xác nhận native DWG/document+graph/codec/preservation, metadata, precision/layers/session adapter, upstream port/build/license hoặc AutoCAD AUDIT. Giữ các baseline cũ. Tiếp tục thiết kế Layers/Properties nâng cao thành scope riêng, chưa duyệt bytes mới và chưa triển khai runtime."
    },
    {
      "screen": "CAD-LAYERS-ADVANCED",
      "baseline_id": "CAD-LAYERS-ADVANCED-B01",
      "date": "2026-11-14",
      "quote": "ok,duyệt",
      "scope": "Duyệt Layers/Properties nâng cao B01 vừa trình qua docs/drafts/mini-cad-layers-advanced/review/B01/REVIEW.html: 15 layouts và năm contracts F-LAYER-ISOLATE-VIEW, F-MATCH-GENERAL, F-PROPERTY-GEOMETRY, F-ADVANCED-ELIGIBILITY, F-ADVANCED-LIFECYCLE theo prepared SPEC. Bao gồm Isolate/Restore view-only không đổi On/Freeze/Lock/current/history, Match layer/color/linetype/lineweight theo source/destination/field mask giữ raw ByLayer, geometry LINE endpoints và CIRCLE/ARC +Z center/radius với ARC angles giữ nguyên, eligibility, Preview/Apply/Cancel và history. ByBlock preserve-only, locked/xref/unsupported targets reject cả set theo bounded profile. Giữ UI chính và các baseline trước. Đây là approval thiết kế, không xác nhận native DWG/document+graph/codec/preservation, metadata, native selection/snap/precision/layers/session integration, upstream build/port/license hoặc independent AutoCAD AUDIT đã đạt. Không suy thành yêu cầu triển khai runtime hoặc mở thêm workflow nâng cao chưa được trình."
    },
    {
      "screen": "CAD-PRECISION-UX",
      "baseline_id": "CAD-PRECISION-UX-B01",
      "date": "2026-11-24",
      "quote": "ok,duyệt",
      "scope": "Duyệt Gói 1 Precision & Speed UX B01 vừa trình qua docs/drafts/mini-cad-precision-ux/review/B01/REVIEW.html: 14 biến thể giao diện và 6 hợp đồng chức năng F-OSNAP-EXTENDED, F-OTRACK-POLAR, F-DIRECT-DISTANCE-REPEAT, F-GRIPS-DIRECT, F-DYNAMIC-HUD-ALIASES, F-PRECISION-UX-LIFECYCLE theo SPEC đã đóng gói. Bao gồm OSNAP 8 chế độ (END, MID, CEN, INT, QUA lọc theo góc quét ARC, PER, TAN, NEA mặc định tắt) + hộp thoại Drafting Settings (OS) + One-Shot override; OTRACK (F11) thu nhận tối đa 2 điểm (+) và bắt giao tia ảo + Polar (F10) đa góc 90/45/30/15° loại trừ Ortho (F8); Direct Distance Entry + khóa góc <θ + phím Spacebar nộp lệnh/lặp lại lệnh gần nhất; Cold/Hot Grips chỉnh sửa trực tiếp cho thực thể mở khóa (ẩn toàn bộ grip trên layer khóa) kèm Esc hủy và 1 transaction Undo/Redo; Dynamic Input HUD (F12) và bộ alias phổ thông (E, CP, MA, LAYISO/LAYUNISO, LAYOFF/LAYON, PR/CH/MO, OS, Z). Giữ nguyên khung làm việc chính và 9 baseline đã duyệt trước đó. Đây là phê duyệt thiết kế & hợp đồng hành vi, chưa xác nhận tích hợp runtime/DWG native."
    },
    {
      "screen": "CAD-MODIFY-CLEANUP",
      "baseline_id": "CAD-MODIFY-CLEANUP-B01",
      "date": "2026-11-24",
      "quote": "duyêht",
      "scope": "Duyệt Gói 2 Essential Modify, Inquiry & CNC Cleanup B01 vừa trình qua docs/drafts/mini-cad-modify-cleanup/review/B01/REVIEW.html: 15 biến thể giao diện và 7 hợp đồng chức năng F-FILLET-CORNER, F-CHAMFER-BEVEL, F-STRETCH-CROSSING, F-POLYLINE-JOIN-EXPLODE, F-BREAK-LENGTHEN-CURVES, F-INQUIRY-MEASURE, F-CNC-OVERKILL-CLEANUP theo SPEC đã đóng gói. Bao gồm FILLET cung tiếp tuyến (R>0) và góc sắc R=0/Shift; CHAMFER theo Distance (D1,D2) & Angle; STRETCH theo vùng Crossing (kéo đỉnh cắt ngang, dời cứng thực thể/CIRCLE nằm trọn trong vùng); JOIN & EXPLODE bảo toàn hệ số cong bulge = tan(sweep/4); BREAK, BREAKATPOINT, LENGTHEN, Quick TRIM/EXTEND (giữ Shift đảo nhanh) & OFFSET contour/arc; MEASUREGEOM chỉ đọc (Quick, DIST, Net Area trừ đảo lỗ CNC & chu vi cắt, LIST); và OVERKILL quét Dry-Run dọn trùng lặp/đoạn vụn/chồng lấn trong 1 Undo. Giữ nguyên UI chính và 10 baseline đã duyệt trước đó. Đây là phê duyệt thiết kế & hợp đồng hành vi, chưa xác nhận tích hợp runtime/DWG native."
    },
    {
      "screen": "CAD-PATTERN-DRAW",
      "baseline_id": "CAD-PATTERN-DRAW-B01",
      "date": "2026-11-24",
      "quote": "duyệt 3",
      "scope": "Duyệt Gói 3 Pattern & Extended Draw B01 vừa trình qua docs/drafts/mini-cad-pattern-draw/review/B01/REVIEW.html: 14 biến thể giao diện và 7 hợp đồng chức năng F-ARRAY-RECT, F-ARRAY-POLAR, F-POLYGON-REGULAR, F-ELLIPSE-ANALYTIC, F-SPLINE-FIT-CV, F-PLINE-ARC-SLOT, F-XLINE-RAY-CONSTRUCT theo SPEC đã đóng gói. Bao gồm ARRAYRECT lưới chữ nhật (Associative=No, trần 1000 bản sao); ARRAYPOLAR mảng xoay mặt bích (Rotate ON/OFF); POLYGON đa giác đều 3..1024 cạnh (Inscribed, Circumscribed AF, 2-Point Edge); ELLIPSE & Cung Elip chuẩn hóa DXF majorAxis/ratio; SPLINE bậc 3 Fit & CV (mở/khép kín); PLINE Line+Arc bulge & rãnh hạt đậu SLOT; và XLINE/RAY đường gióng [NON-CUT] kèm Trim hữu hạn hóa (XLINE → RAY → LINE). Giữ nguyên UI chính và 11 baseline đã duyệt trước đó. Đây là phê duyệt thiết kế & hợp đồng hành vi, chưa xác nhận tích hợp runtime/DWG native."
    },
    {
      "screen": "CAD-ANNOTATE-BLOCKS-PLOT",
      "baseline_id": "CAD-ANNOTATE-BLOCKS-PLOT-B01",
      "date": "2026-11-24",
      "quote": "duyệt gói 4",
      "scope": "Duyệt Gói 4 Annotations, Blocks, Purge & Plot B01 vừa trình qua docs/drafts/mini-cad-annotate-blocks-plot/review/B01/REVIEW.html: 15 biến thể giao diện và 7 hợp đồng chức năng F-TEXT-MTEXT-UNICODE, F-DIMENSIONS-2D, F-MLEADER-CALLOUT, F-HATCH-ISLANDS, F-BLOCK-INSERT-EXPLODE, F-PURGE-UNITS, F-PLOT-EXPORTPDF theo SPEC đã đóng gói. Bao gồm TEXT/MTEXT Unicode tiếng Việt tách bạch [NON-CUT] và [ETCH-MARK]; bộ kích thước cơ khí ISO-25 (DIMLINEAR, DIMALIGNED, DIMRADIUS, DIMDIAMETER, DIMANGULAR, DIMORDINATE) và MLEADER; HATCH (ANSI31/ANSI32/SOLID) tự động trừ đảo kín bên trong và bỏ qua OSNAP; BLOCK/INSERT kèm EXPLODE kế thừa layer 0; PURGE kiểm toán an toàn và UNITS quy đổi Inch → mm (×25.4); cùng PLOT/EXPORTPDF trang in ISO A4/A3 Vector PDF không làm bẩn tài liệu. Giữ nguyên UI chính và 12 baseline đã duyệt trước đó. Đây là phê duyệt thiết kế & hợp đồng hành vi, chưa xác nhận tích hợp runtime/DWG native."
    },
    {
      "screen": "CAD-WORKFLOW-COMPLETION",
      "baseline_id": "CAD-WORKFLOW-COMPLETION-B01",
      "date": "2026-11-24",
      "quote": "duyệt 5",
      "scope": "Duyệt Gói 5 Workflow Completion & Gap Closure B01 vừa trình qua docs/drafts/mini-cad-workflow-completion/review/B01/REVIEW.html: 16 biến thể giao diện và 8 hợp đồng chức năng F-CURVES-MECH-MODES, F-REFERENCE-ALIGN-TRANSFORMS, F-CROSS-ENTITY-MIRRTEXT, F-PLINE-VERTEX-FENCE, F-BOUNDARY-CONTOUR, F-CLIPBOARD-MULTITAB, F-SELECTSIMILAR-CENTER-DIMCHAIN, F-FORGIVING-DXF-ACI-LTYPES theo SPEC đã đóng gói. Khép kín toàn bộ các Gap so với AutoCAD 2D phổ thông gồm CIRCLE Center-Diameter & TTR, ARC CSE & SER; SCALE/ROTATE Reference + Copy & ALIGN 2 cặp điểm; ma trận biến đổi đa thực thể kèm MIRRTEXT=0; Polyline Multi-Grip (Add/Remove Vertex, Line↔Arc) & TRIM Fence; BOUNDARY (BO) dò biên kín CNC; Clipboard liên tab COPYCLIP/COPYBASE/PASTECLIP/PASTEBLOCK; SELECTSIMILAR/QSELECT, CENTERMARK/CENTERLINE & DIMCONTINUE/DIMBASELINE; cùng Forgiving DXF (R12..2018+, 256 màu ACI, nét CENTER/HIDDEN/PHANTOM). Giữ nguyên UI chính và 13 baseline đã duyệt trước đó. Đây là phê duyệt thiết kế & hợp đồng hành vi, chưa xác nhận tích hợp runtime/DWG native."
    }
  ],
  "updated": "2026-11-24"
}
```
