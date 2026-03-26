# 🎯 KẾ HOẠCH THỰC THI - SMART CUT QUOTE O2O

**Dựa trên:** [01-KE-HOACH-TONG-QUAN.md](./01-KE-HOACH-TONG-QUAN.md)
**Timeline:** 3-4 tháng (12-16 tuần)
**Team Size:** 1-2 developers

---

## 📅 ROADMAP TỔNG THỂ

```
Phase 1: Foundation & WASM (4 tuần)        ████████░░░░░░░░
Phase 2: Web App MVP (4 tuần)              ░░░░░░░░████████░░░░░░░░
Phase 3: Desktop Integration (3 tuần)     ░░░░░░░░░░░░░░░░███████░░░
Phase 4: Testing & Launch (2 tuần)        ░░░░░░░░░░░░░░░░░░░░░░░████
Phase 5: Referral & Polish (3 tuần)       ░░░░░░░░░░░░░░░░░░░░░░░░░░███

Total: 16 tuần (4 tháng)
```

---

## 🔥 PHASE 1: FOUNDATION & WASM (Tuần 1-4)

**Mục tiêu:** Xây dựng nền tảng WASM và setup infrastructure

### Week 1: Setup & Research

#### Task 1.1: Setup Supabase Project
**Priority:** 🔴 Critical
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] Tạo Supabase project mới
- [ ] Setup database schema (chạy migrations)
- [ ] Cấu hình Storage bucket cho DXF files
- [ ] Tạo API keys
- [ ] Test connection từ local

**Deliverables:**
- Supabase project URL
- API keys (anon, service_role)
- Database với 4 tables: workshops, web_orders, referral_codes, sync_logs

**File liên quan:**
- Tạo: `/supabase/migrations/001_create_workshops.sql`
- Tạo: `/supabase/migrations/002_create_web_orders.sql`
- Tạo: `/supabase/migrations/003_create_referral_codes.sql`
- Tạo: `/supabase/migrations/004_create_sync_logs.sql`

---

#### Task 1.2: Setup Next.js Project
**Priority:** 🔴 Critical
**Estimated Time:** 3 giờ

**Checklist:**
- [ ] `npx create-next-app@latest web --typescript --tailwind --app`
- [ ] Install dependencies:
  - `@supabase/supabase-js`
  - `zustand`
  - `zod`
  - `react-hook-form`
  - `shadcn/ui` CLI
- [ ] Setup folder structure (app, components, lib)
- [ ] Configure Tailwind + shadcn/ui
- [ ] Setup environment variables (.env.local)

**Deliverables:**
- Working Next.js dev server
- Basic folder structure
- Environment config

**Commands:**
```bash
cd web
npm install @supabase/supabase-js zustand zod react-hook-form
npx shadcn-ui@latest init
```

---

#### Task 1.3: Research WASM Build Process
**Priority:** 🟡 High
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Study `refactor_sparrow_rust` codebase
- [ ] Identify core nesting logic to port
- [ ] Test build với `wasm-pack`
- [ ] Benchmark WASM vs Native performance
- [ ] Document build process

**Deliverables:**
- Build script (`build.sh`)
- Performance benchmark report
- List of functions to expose to JS

**Commands:**
```bash
cd refactor_sparrow_rust
cargo build --release
wasm-pack build --target web --out-dir test-wasm
```

---

### Week 2: WASM Development

#### Task 2.1: Create WASM Project
**Priority:** 🔴 Critical
**Estimated Time:** 8 giờ

**Checklist:**
- [ ] Create `/wasm` folder với Cargo.toml
- [ ] Copy nesting logic từ `refactor_sparrow_rust`
- [ ] Add wasm-bindgen dependencies
- [ ] Expose functions:
  - `parse_dxf(file_content: String) -> Result<DxfData>`
  - `run_nesting(items: Vec<Item>, config: Config) -> NestingResult`
  - `generate_svg(result: NestingResult) -> String`
- [ ] Handle errors properly (Result type)

**Deliverables:**
- `/wasm/src/lib.rs` với exported functions
- `/wasm/Cargo.toml` configured
- Build successfully to WASM

**File structure:**
```
wasm/
├── Cargo.toml
├── src/
│   ├── lib.rs          # Main entry, wasm_bindgen exports
│   ├── nesting/
│   │   ├── mod.rs
│   │   ├── algorithm.rs
│   │   └── serializer.rs
│   └── dxf/
│       └── parser.rs
└── build.sh
```

---

#### Task 2.2: Optimize WASM Bundle
**Priority:** 🟡 High
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] Run `wasm-pack build --release`
- [ ] Optimize với `wasm-opt -Oz`
- [ ] Measure bundle size (target: <3MB)
- [ ] Test load time on slow 3G
- [ ] Add compression (gzip/brotli)

**Deliverables:**
- Optimized WASM file (<3MB)
- Build script with optimization
- Performance metrics

**Build script:**
```bash
#!/bin/bash
wasm-pack build --target web --release
wasm-opt -Oz -o pkg/optimized_bg.wasm pkg/smart_cut_wasm_bg.wasm
cp pkg/optimized_bg.wasm ../web/public/wasm/
cp pkg/smart_cut_wasm.js ../web/public/wasm/
```

---

#### Task 2.3: Test WASM Integration
**Priority:** 🟡 High
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Create test HTML page
- [ ] Load WASM module
- [ ] Test với real DXF files
- [ ] Verify SVG output
- [ ] Test trên mobile browsers (iOS Safari, Chrome Android)
- [ ] Handle timeout (30s max)

**Deliverables:**
- Test page: `/web/test-wasm.html`
- Test results document
- Browser compatibility matrix

---

### Week 3: DXF Converter Migration

#### Task 3.1: Port DXF Converter to TypeScript
**Priority:** 🔴 Critical
**Estimated Time:** 10 giờ

**Checklist:**
- [ ] Study `refactor_dxf_converter_js` logic
- [ ] Create `/web/lib/dxf/parser.ts`
- [ ] Port conversion logic:
  - DXF entities → JSON
  - Extract metadata (dimensions, area, cut length)
  - Handle layers
- [ ] Add TypeScript types
- [ ] Write unit tests

**Deliverables:**
- `/web/lib/dxf/parser.ts`
- `/web/lib/dxf/types.ts`
- Test coverage >80%

**Key functions:**
```typescript
export async function parseDxfFile(file: File): Promise<DxfData>
export function convertDxfToJson(dxfData: DxfData): ItemGeometry[]
export function extractMetadata(dxfData: DxfData): DxfMetadata
```

---

#### Task 3.2: Create DXF Preview Component
**Priority:** 🟢 Medium
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Install Three.js
- [ ] Create `<DxfPreview />` component
- [ ] Render DXF entities as 3D lines
- [ ] Add zoom/pan controls
- [ ] Show dimensions overlay
- [ ] Lightweight (no full healing UI)

**Deliverables:**
- `/web/components/dxf/DxfPreview.tsx`
- Reusable component với props interface

---

### Week 4: Database & API Setup

#### Task 4.1: Create Supabase Client
**Priority:** 🔴 Critical
**Estimated Time:** 3 giờ

**Checklist:**
- [ ] Create `/web/lib/supabase/client.ts`
- [ ] Setup client-side client (anon key)
- [ ] Setup server-side client (service_role)
- [ ] Add TypeScript types from database
- [ ] Test CRUD operations

**Deliverables:**
- Supabase client singleton
- Type-safe database queries

**Code:**
```typescript
// /web/lib/supabase/client.ts
import { createClient } from '@supabase/supabase-js'
import type { Database } from './types'

export const supabase = createClient<Database>(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)
```

---

#### Task 4.2: Build API Routes
**Priority:** 🔴 Critical
**Estimated Time:** 8 giờ

**API Endpoints:**

1. **POST /api/orders/create**
   - Create new web order
   - Generate order number
   - Upload files to storage
   - Return order ID

2. **GET /api/orders/[id]**
   - Get order details
   - Include signed URLs for files

3. **GET /api/orders/sync**
   - For desktop app
   - Query params: workshop_id, since (timestamp)
   - Return new orders

4. **POST /api/referral/validate**
   - Validate referral code
   - Return discount amount

5. **GET /api/workshop/settings**
   - Get workshop config
   - Return materials, pricing, etc.

**Deliverables:**
- 5 API routes implemented
- Input validation với Zod
- Error handling
- API documentation

---

#### Task 4.3: Create Pricing Service
**Priority:** 🔴 Critical
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Port logic từ `smart-cut-quote/src/services/pricingServiceV2.ts`
- [ ] Create `/web/lib/pricing/calculator.ts`
- [ ] Functions:
  - `calculateMaterialCost()`
  - `calculateCuttingCost()`
  - `calculatePiercingCost()`
  - `calculateOperationsCost()`
  - `calculateTotalWithMarkup()`
  - `applyReferralDiscount()`
- [ ] Add unit tests

**Deliverables:**
- Pricing calculator module
- Test suite
- Documentation

---

## 🌐 PHASE 2: WEB APP MVP (Tuần 5-8)

**Mục tiêu:** Build customer-facing web app

### Week 5: Landing Page & Upload

#### Task 5.1: Design & Build Landing Page
**Priority:** 🟡 High
**Estimated Time:** 8 giờ

**Checklist:**
- [ ] Hero section
  - Headline: "Báo giá cắt laser tức thì - Chỉ trong 2 phút"
  - CTA: "Bắt đầu báo giá"
  - Hero image/video
- [ ] Features section
  - Upload DXF
  - Instant quote
  - Professional PDF
- [ ] Pricing guide table (vật liệu reference)
- [ ] Testimonials (fake data cho demo)
- [ ] Footer (contact info)

**Deliverables:**
- `/web/app/(marketing)/page.tsx`
- Responsive design (mobile-first)
- shadcn/ui components

---

#### Task 5.2: Build File Upload Page
**Priority:** 🔴 Critical
**Estimated Time:** 10 giờ

**Checklist:**
- [ ] Create `/web/app/quote/upload/page.tsx`
- [ ] Components:
  - `<FileDropzone />` - Drag & drop zone
  - `<FileList />` - Uploaded files list
  - `<MaterialSelector />` - Dropdown per file
  - `<QuantityInput />` - Number input
- [ ] State management (Zustand store)
- [ ] File validation (type, size)
- [ ] Upload to Supabase Storage
- [ ] DXF preview modal

**Deliverables:**
- Upload page working
- Files stored in Supabase
- State persisted in Zustand

**Zustand Store:**
```typescript
interface QuoteStore {
  files: UploadedFile[]
  addFile: (file: File) => Promise<void>
  removeFile: (id: string) => void
  updateFileConfig: (id: string, config: FileConfig) => void
  // ...
}
```

---

#### Task 5.3: Referral Input Component
**Priority:** 🟢 Medium
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] Create `<ReferralInput />`
- [ ] Validate code real-time
- [ ] Show discount badge if valid
- [ ] Store in Zustand state
- [ ] Visual feedback (success/error)

**Deliverables:**
- Referral component
- API integration

---

### Week 6: Processing & Quote Result

#### Task 6.1: Build Processing Page
**Priority:** 🔴 Critical
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Create `/web/app/quote/processing/page.tsx`
- [ ] Loading animation (lottie or CSS)
- [ ] Progress steps:
  - "Đang phân tích DXF..." (30%)
  - "Đang tối ưu bố trí..." (60%)
  - "Đang tính giá..." (90%)
  - "Hoàn tất!" (100%)
- [ ] Timeout handler (30s → redirect to contact)

**Deliverables:**
- Processing page với smooth UX
- Error handling

---

#### Task 6.2: Integrate WASM Nesting
**Priority:** 🔴 Critical
**Estimated Time:** 10 giờ

**Workflow:**
```
User clicks "Tiếp tục"
  ↓
For each file:
  1. Read DXF from storage
  2. Parse with DXF library
  3. Convert to JSON geometry
  ↓
Group by material (batch nesting)
  ↓
For each batch:
  1. Load WASM module (lazy)
  2. Call run_nesting(items, config)
  3. Get SVG + placements
  ↓
Calculate pricing
  ↓
Store result in Zustand
  ↓
Navigate to result page
```

**Checklist:**
- [ ] WASM loader utility
- [ ] Batch logic (group by material)
- [ ] Error handling (try-catch)
- [ ] Progress callback
- [ ] Store result

**Deliverables:**
- WASM integration working
- Nesting result stored

---

#### Task 6.3: Build Quote Result Page
**Priority:** 🔴 Critical
**Estimated Time:** 12 giờ

**Checklist:**
- [ ] Create `/web/app/quote/result/page.tsx`
- [ ] Components:
  - `<NestingViewer />` - SVG display với zoom/pan
  - `<PriceBreakdown />` - Chi tiết giá
  - `<UtilizationBadge />` - % sử dụng nguyên liệu
- [ ] Show all batches (nếu nhiều vật liệu)
- [ ] Download preview PDF (jsPDF)
- [ ] CTA: "Đặt hàng ngay"

**PriceBreakdown UI:**
```
┌──────────────────────────────────┐
│ CHI TIẾT BÁO GIÁ                │
├──────────────────────────────────┤
│ Vật liệu          1,200,000đ    │
│ Chi phí gia công    800,000đ    │
│ Chiết khấu         -100,000đ    │
│ Thuế VAT (10%)      200,000đ    │
├──────────────────────────────────┤
│ TỔNG CỘNG        2,100,000đ    │
└──────────────────────────────────┘
```

**Deliverables:**
- Result page với pricing
- SVG viewer interactive
- PDF export working

---

### Week 7: Order Submission

#### Task 7.1: Build Contact Form Page
**Priority:** 🔴 Critical
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Create `/web/app/quote/submit/page.tsx`
- [ ] React Hook Form + Zod validation
- [ ] Fields:
  - Họ tên (required, min 2 chars)
  - SĐT (required, Vietnam format: 0XXXXXXXXX)
  - Ghi chú (optional, textarea)
- [ ] Checkbox điều khoản (required)
- [ ] Submit handler → API call

**Validation Schema:**
```typescript
const orderSchema = z.object({
  customerName: z.string().min(2).max(100),
  customerPhone: z.string().regex(/^0[0-9]{9}$/),
  customerNotes: z.string().max(500).optional(),
  agreeTerms: z.boolean().refine(val => val === true)
})
```

**Deliverables:**
- Form page với validation
- Error messages tiếng Việt

---

#### Task 7.2: Order Submission Logic
**Priority:** 🔴 Critical
**Estimated Time:** 8 giờ

**Checklist:**
- [ ] Collect all data từ Zustand:
  - files config
  - nesting result
  - pricing
  - referral code
- [ ] Call `POST /api/orders/create`
- [ ] Generate order number (WO-XXXX)
- [ ] Update referral stats if applicable
- [ ] Generate referral code for customer
- [ ] Navigate to confirmation

**API Logic:**
```typescript
// POST /api/orders/create
async function createOrder(data: OrderInput) {
  // 1. Generate order number
  const orderNumber = await generateOrderNumber(workshopId)

  // 2. Insert order
  const { data: order } = await supabase
    .from('web_orders')
    .insert({
      workshop_id: workshopId,
      order_number: orderNumber,
      customer_name: data.customerName,
      customer_phone: data.customerPhone,
      files: data.files,
      nesting_result: data.nestingResult,
      pricing: data.pricing,
      referral_code: data.referralCode,
      // ...
    })

  // 3. Create/update referral code for customer
  await upsertReferralCode(workshopId, data.customerPhone, data.customerName)

  // 4. Update referral stats if used
  if (data.referralCode) {
    await updateReferralUsage(data.referralCode, discount)
  }

  return order
}
```

**Deliverables:**
- Order creation working
- Referral system integrated

---

#### Task 7.3: Build Confirmation Page
**Priority:** 🟡 High
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Create `/web/app/quote/confirmation/page.tsx`
- [ ] Show order number
- [ ] Show customer referral code
- [ ] Share buttons:
  - Copy to clipboard
  - Facebook share
  - Zalo share
- [ ] Download PDF button
- [ ] "Đặt thêm đơn mới" button

**Deliverables:**
- Confirmation page
- Share functionality
- Good UX closing

---

### Week 8: Multi-tenant & Polish

#### Task 8.1: Implement Subdomain Routing
**Priority:** 🔴 Critical
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Setup middleware.ts
- [ ] Extract subdomain from request
- [ ] Query workshop by subdomain
- [ ] Store in request context
- [ ] Handle 404 for invalid subdomain

**Middleware:**
```typescript
// /web/middleware.ts
export function middleware(req: NextRequest) {
  const hostname = req.headers.get('host') || ''
  const subdomain = hostname.split('.')[0]

  // Lookup workshop
  const workshop = await getWorkshopBySubdomain(subdomain)

  if (!workshop) {
    return NextResponse.redirect('/404')
  }

  // Pass to request
  req.headers.set('x-workshop-id', workshop.id)

  return NextResponse.next()
}
```

**Deliverables:**
- Subdomain routing working
- Workshop context available

---

#### Task 8.2: Workshop Settings Integration
**Priority:** 🟡 High
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Load workshop settings on page load
- [ ] Populate materials dropdown from settings
- [ ] Use workshop pricing config
- [ ] Show workshop logo & company info
- [ ] Apply workshop-specific markup

**Settings Hook:**
```typescript
function useWorkshopSettings() {
  const [settings, setSettings] = useState<WorkshopSettings | null>(null)

  useEffect(() => {
    // Get workshop ID from context/middleware
    const workshopId = getWorkshopId()

    // Load settings
    fetch(`/api/workshop/settings?id=${workshopId}`)
      .then(res => res.json())
      .then(data => setSettings(data))
  }, [])

  return settings
}
```

**Deliverables:**
- Settings loaded dynamically
- Multi-workshop support verified

---

#### Task 8.3: Responsive Design & Mobile Testing
**Priority:** 🟡 High
**Estimated Time:** 8 giờ

**Checklist:**
- [ ] Test all pages on mobile (iOS, Android)
- [ ] Fix layout issues
- [ ] Touch-friendly buttons (min 44px)
- [ ] Test WASM on mobile browsers
- [ ] Optimize images
- [ ] Add meta tags (SEO, OG)
- [ ] PWA manifest (optional)

**Deliverables:**
- Fully responsive web app
- Mobile test report

---

## 🔗 PHASE 3: DESKTOP INTEGRATION (Tuần 9-11)

**Mục tiêu:** Sync web orders to desktop app

### Week 9: Desktop Sync Service

#### Task 9.1: Create Supabase Client in Desktop
**Priority:** 🔴 Critical
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] Install `@supabase/supabase-js` in desktop project
- [ ] Create `/smart-cut-quote/src/services/supabaseClient.ts`
- [ ] Use service_role key (stored securely)
- [ ] Test connection

**File:**
```typescript
// /smart-cut-quote/src/services/supabaseClient.ts
import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY
)
```

**Deliverables:**
- Supabase client configured
- Env vars setup

---

#### Task 9.2: Build Web Order Sync Service
**Priority:** 🔴 Critical
**Estimated Time:** 10 giờ

**Sync Strategy: Polling (Simple)**

**Service:**
```typescript
// /smart-cut-quote/src/services/webOrderSync.ts

class WebOrderSyncService {
  private workshopId: string
  private intervalId: NodeJS.Timeout | null = null

  async startSync(intervalMs = 30000) {
    // Poll every 30s
    this.intervalId = setInterval(() => {
      this.syncOrders()
    }, intervalMs)
  }

  async syncOrders() {
    const lastSync = await this.getLastSyncTime()

    // Query new orders
    const { data: orders } = await supabase
      .from('web_orders')
      .select('*')
      .eq('workshop_id', this.workshopId)
      .eq('synced_to_desktop', false)
      .gte('created_at', lastSync)

    if (orders && orders.length > 0) {
      // Show notification
      this.showNotification(`${orders.length} đơn mới từ web!`)

      // Store locally
      await this.saveOrdersLocally(orders)

      // Mark as synced
      await this.markAsSynced(orders.map(o => o.id))

      // Update last sync time
      await this.updateLastSyncTime()
    }
  }

  private async saveOrdersLocally(orders: WebOrder[]) {
    // Save to SQLite local database
    for (const order of orders) {
      await Database.execute(
        'INSERT INTO web_orders (id, data) VALUES (?, ?)',
        [order.id, JSON.stringify(order)]
      )
    }
  }

  // ...
}
```

**Checklist:**
- [ ] Polling logic
- [ ] Local storage (SQLite)
- [ ] Notification system
- [ ] Error handling
- [ ] Resume on app restart

**Deliverables:**
- Sync service working
- Background sync every 30s

---

#### Task 9.3: Add Local Database Table
**Priority:** 🔴 Critical
**Estimated Time:** 3 giờ

**Migration:**
```sql
-- /smart-cut-quote/src-tauri/migrations/010_web_orders.sql

CREATE TABLE IF NOT EXISTS web_orders_local (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  data TEXT NOT NULL, -- JSON blob
  status TEXT DEFAULT 'pending',
  synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP,
  approved_at TIMESTAMP
);

CREATE INDEX idx_web_orders_status ON web_orders_local(status);
```

**Checklist:**
- [ ] Create migration file
- [ ] Run migration
- [ ] Test CRUD operations
- [ ] Add to repository module

**Deliverables:**
- Database table created
- Repository functions

---

### Week 10: Desktop UI Components

#### Task 10.1: Create Web Orders Tab
**Priority:** 🔴 Critical
**Estimated Time:** 8 giờ

**Checklist:**
- [ ] Add new tab to Dashboard: "Đơn Hàng Web"
- [ ] Badge with count of pending orders
- [ ] List view với MUI DataGrid
- [ ] Columns:
  - Order Number
  - Customer Name
  - Phone
  - Total Amount
  - Status
  - Created At
  - Actions
- [ ] Filter by status
- [ ] Search by name/phone
- [ ] Sort by date

**Component:**
```typescript
// /smart-cut-quote/src/components/WebOrders/WebOrderList.tsx

export function WebOrderList() {
  const [orders, setOrders] = useState<WebOrder[]>([])
  const [filter, setFilter] = useState<StatusFilter>('pending')

  useEffect(() => {
    loadOrders()

    // Subscribe to sync events
    window.addEventListener('web-orders-synced', loadOrders)

    return () => {
      window.removeEventListener('web-orders-synced', loadOrders)
    }
  }, [filter])

  const columns = [
    { field: 'order_number', headerName: 'Mã đơn', width: 120 },
    { field: 'customer_name', headerName: 'Khách hàng', width: 200 },
    // ...
  ]

  return (
    <Box>
      <Stack direction="row" spacing={2} mb={2}>
        <TextField placeholder="Tìm kiếm..." onChange={handleSearch} />
        <Select value={filter} onChange={handleFilterChange}>
          <MenuItem value="pending">Chờ xử lý</MenuItem>
          <MenuItem value="reviewing">Đang xem</MenuItem>
          <MenuItem value="approved">Đã duyệt</MenuItem>
          <MenuItem value="rejected">Từ chối</MenuItem>
        </Select>
      </Stack>

      <DataGrid
        rows={orders}
        columns={columns}
        onRowClick={handleRowClick}
      />
    </Box>
  )
}
```

**Deliverables:**
- Web Orders tab in Dashboard
- List view working
- Filters & search

---

#### Task 10.2: Build Order Detail View
**Priority:** 🔴 Critical
**Estimated Time:** 12 giờ

**Checklist:**
- [ ] Create `<WebOrderDetail />` component
- [ ] Display:
  - Customer info (name, phone, notes)
  - Referral info (if applicable)
  - Files list (similar to Part Library)
  - Nesting SVG viewer
  - Price breakdown
- [ ] Actions:
  - Re-run nesting
  - Open healing (reuse existing DxfHealing)
  - Edit pricing
  - Approve
  - Reject
- [ ] Integration với existing services

**Component Structure:**
```tsx
<WebOrderDetail orderId={orderId}>
  <CustomerInfoCard />
  <ReferralInfoCard />

  <FileListSection>
    {files.map(file => (
      <FileCard
        file={file}
        onEdit={() => openHealing(file)}
        onReNest={() => runNesting(file)}
      />
    ))}
  </FileListSection>

  <NestingResultSection>
    <SvgViewer svg={order.nesting_result.svg} />
    <UtilizationDisplay value={order.nesting_result.utilization} />
  </NestingResultSection>

  <PricingSection>
    <PriceBreakdownTable data={order.pricing} />
    <Button onClick={editPricing}>Chỉnh sửa giá</Button>
  </PricingSection>

  <ActionsSection>
    <Button variant="contained" color="success" onClick={approve}>
      ✅ Duyệt đơn & Gửi PDF
    </Button>
    <Button variant="outlined" color="error" onClick={reject}>
      ❌ Từ chối
    </Button>
  </ActionsSection>
</WebOrderDetail>
```

**Deliverables:**
- Detail view component
- All actions working
- Reuse existing components

---

#### Task 10.3: Implement Approval Flow
**Priority:** 🔴 Critical
**Estimated Time:** 8 giờ

**Flow:**
```
Sale clicks "Duyệt đơn"
  ↓
Show confirmation dialog
  ↓
User confirms
  ↓
1. Generate official PDF (reuse pdfService)
2. Save to desktop database as regular quote
3. Update cloud: status = 'approved', approved_at = NOW()
4. (Optional) Send email to customer
  ↓
Show success message
Navigate back to list
```

**Checklist:**
- [ ] Approval dialog component
- [ ] Convert web order → Quote object
- [ ] Save to desktop database (quotes table)
- [ ] Update cloud via API
- [ ] Generate & store PDF
- [ ] Success notification

**Code:**
```typescript
async function approveOrder(order: WebOrder) {
  // 1. Convert to Quote format
  const quote = convertWebOrderToQuote(order)

  // 2. Save locally
  await quoteRepository.insert(quote)

  // 3. Generate PDF
  const pdf = await pdfService.generateQuotePdf(quote)
  await savePdf(pdf, quote.id)

  // 4. Update cloud
  await supabase
    .from('web_orders')
    .update({
      status: 'approved',
      approved_at: new Date().toISOString()
    })
    .eq('id', order.id)

  // 5. Show notification
  showNotification('Đơn hàng đã được duyệt!')
}
```

**Deliverables:**
- Approval flow complete
- Quote saved to desktop DB
- Cloud updated

---

### Week 11: Testing & Bug Fixes

#### Task 11.1: End-to-End Testing
**Priority:** 🔴 Critical
**Estimated Time:** 12 giờ

**Test Scenarios:**

1. **Happy Path:**
   - Customer uploads files → Get quote → Submit order
   - Desktop syncs → Sale reviews → Approve
   - Verify quote in desktop database

2. **Referral Flow:**
   - Customer A orders → Get referral code
   - Customer B uses code → Verify discount
   - Check referral_codes table stats

3. **Multi-tenant:**
   - Create 2 workshops
   - Submit orders to each
   - Verify isolation (xuong1 doesn't see xuong2 orders)

4. **Error Handling:**
   - Invalid DXF file
   - WASM timeout
   - Network failure during sync
   - Invalid referral code

**Checklist:**
- [ ] Write test cases
- [ ] Manual testing
- [ ] Fix bugs found
- [ ] Document issues

**Deliverables:**
- Test report
- Bug list
- Fixes applied

---

#### Task 11.2: Performance Testing
**Priority:** 🟡 High
**Estimated Time:** 6 giờ

**Metrics to Test:**
- [ ] Page load time (<3s)
- [ ] WASM load time (<5s)
- [ ] Nesting processing time (<30s for 20 files)
- [ ] Desktop sync latency (<30s)
- [ ] Database query performance

**Tools:**
- Lighthouse (Web Vitals)
- Chrome DevTools (Network, Performance)
- Tauri DevTools

**Deliverables:**
- Performance report
- Optimization suggestions

---

#### Task 11.3: Security Audit
**Priority:** 🟡 High
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] SQL injection prevention (parameterized queries)
- [ ] XSS prevention (input sanitization)
- [ ] CSRF protection (Next.js built-in)
- [ ] Rate limiting tested
- [ ] File upload validation
- [ ] API key security (not exposed)
- [ ] Supabase RLS policies (if using)

**Deliverables:**
- Security checklist
- Vulnerabilities fixed

---

## 🚀 PHASE 4: TESTING & LAUNCH (Tuần 12-13)

**Mục tiêu:** Production deployment & launch

### Week 12: Deployment Preparation

#### Task 12.1: Setup Production Environment
**Priority:** 🔴 Critical
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Vercel project setup
- [ ] Add environment variables
- [ ] Configure custom domain
- [ ] Wildcard subdomain DNS (*.giaconglaser.vn)
- [ ] SSL certificates (auto via Vercel)
- [ ] Supabase production instance

**DNS Setup:**
```
A     @                 76.76.21.21 (Vercel)
CNAME *                 cname.vercel-dns.com
CNAME www               cname.vercel-dns.com
```

**Deliverables:**
- Production URLs live
- SSL working
- Subdomains routing

---

#### Task 12.2: Database Migration to Production
**Priority:** 🔴 Critical
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] Run migrations on prod database
- [ ] Seed initial workshop (demo)
- [ ] Test connections
- [ ] Setup backups (daily)
- [ ] Setup monitoring

**Deliverables:**
- Production database ready
- Backup configured

---

#### Task 12.3: WASM Build & Deploy
**Priority:** 🔴 Critical
**Estimated Time:** 3 giờ

**Checklist:**
- [ ] Build optimized WASM
- [ ] Upload to Vercel public folder
- [ ] Test loading on production
- [ ] Enable compression (Vercel auto)

**Deliverables:**
- WASM deployed
- Loading verified

---

#### Task 12.4: Create Workshop Admin Setup
**Priority:** 🟡 High
**Estimated Time:** 6 giờ

**Simple Admin Script:**
```typescript
// /web/scripts/create-workshop.ts

async function createWorkshop(config: WorkshopConfig) {
  const { data: workshop } = await supabase
    .from('workshops')
    .insert({
      subdomain: config.subdomain,
      name: config.name,
      logo_url: config.logoUrl,
      settings: {
        company_info: config.companyInfo,
        materials: config.materials,
        machines: config.machines,
        operations: config.operations,
        pricing: config.pricing,
        referral: {
          enabled: true,
          discount_percentage: 5,
          referee_discount_percentage: 3
        }
      }
    })
    .select()
    .single()

  console.log('Workshop created:', workshop.subdomain)
  return workshop
}

// Usage:
createWorkshop({
  subdomain: 'xuong1',
  name: 'Xưởng Gia Công Laser ABC',
  // ... copy settings from desktop app
})
```

**Checklist:**
- [ ] Create script
- [ ] Test with demo workshop
- [ ] Document process

**Deliverables:**
- Admin script
- Demo workshop created

---

### Week 13: Launch & Monitoring

#### Task 13.1: User Acceptance Testing (UAT)
**Priority:** 🔴 Critical
**Estimated Time:** 10 giờ

**Checklist:**
- [ ] Get real workshop to test
- [ ] Upload real DXF files
- [ ] Submit real orders
- [ ] Test desktop sync
- [ ] Verify pricing accuracy
- [ ] Test on real mobile devices
- [ ] Collect feedback

**Deliverables:**
- UAT report
- Feedback implemented

---

#### Task 13.2: Documentation
**Priority:** 🟡 High
**Estimated Time:** 8 giờ

**Documents to Create:**
- [ ] User guide (customer)
- [ ] Desktop app guide (sale)
- [ ] Admin setup guide
- [ ] API documentation
- [ ] Troubleshooting guide
- [ ] FAQ

**Deliverables:**
- Complete documentation set
- README updated

---

#### Task 13.3: Launch & Monitoring Setup
**Priority:** 🔴 Critical
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] Setup error tracking (Sentry or similar)
- [ ] Setup analytics (Vercel Analytics)
- [ ] Create monitoring dashboard
- [ ] Setup alerts (Supabase alerts)
- [ ] Prepare rollback plan

**Deliverables:**
- Monitoring active
- Alerts configured
- Launch ready

---

## 🎨 PHASE 5: REFERRAL & POLISH (Tuần 14-16)

**Mục tiêu:** Complete referral system & polish UX

### Week 14: Referral System Enhancement

#### Task 14.1: Build Referral Dashboard in Desktop
**Priority:** 🟢 Medium
**Estimated Time:** 8 giờ

**Features:**
- Top referrers leaderboard
- Total discount given
- Referral conversion rate
- Export referral report

**Deliverables:**
- Settings > Referral tab
- Analytics dashboard

---

#### Task 14.2: Social Sharing Optimization
**Priority:** 🟢 Medium
**Estimated Time:** 6 giờ

**Checklist:**
- [ ] Facebook share with OG tags
- [ ] Zalo share deep link
- [ ] QR code generation for offline sharing
- [ ] Track sharing analytics

**Deliverables:**
- Optimized share buttons
- Tracking implemented

---

### Week 15-16: Polish & Optimization

#### Task 15.1: UI/UX Refinement
**Priority:** 🟢 Medium
**Estimated Time:** 12 giờ

**Areas to Polish:**
- [ ] Loading states consistency
- [ ] Error messages user-friendly
- [ ] Success animations
- [ ] Mobile gesture optimization
- [ ] Accessibility (a11y)

**Deliverables:**
- Polished UI
- Better UX

---

#### Task 15.2: Performance Optimization
**Priority:** 🟡 High
**Estimated Time:** 8 giờ

**Optimizations:**
- [ ] Code splitting (Next.js dynamic imports)
- [ ] Image optimization (Next/Image)
- [ ] WASM lazy loading
- [ ] Database query optimization
- [ ] Caching strategy

**Deliverables:**
- Faster load times
- Better performance scores

---

#### Task 15.3: Final Testing & Launch Party
**Priority:** 🟢 Medium
**Estimated Time:** 4 giờ

**Checklist:**
- [ ] Final round of testing
- [ ] Fix remaining bugs
- [ ] Prepare marketing materials
- [ ] Announce to first workshop
- [ ] Celebrate! 🎉

**Deliverables:**
- Production launch
- First real customers

---

## 📊 PROGRESS TRACKING

### Weekly Checklist

**Week 1:**
- [ ] Supabase setup
- [ ] Next.js project
- [ ] WASM research

**Week 2:**
- [ ] WASM build working
- [ ] Optimized bundle
- [ ] Browser testing

**Week 3:**
- [ ] DXF converter ported
- [ ] Preview component

**Week 4:**
- [ ] Supabase client
- [ ] API routes
- [ ] Pricing service

**Week 5:**
- [ ] Landing page
- [ ] Upload page
- [ ] Referral input

**Week 6:**
- [ ] Processing page
- [ ] WASM integration
- [ ] Result page

**Week 7:**
- [ ] Contact form
- [ ] Order submission
- [ ] Confirmation page

**Week 8:**
- [ ] Multi-tenant
- [ ] Settings integration
- [ ] Mobile responsive

**Week 9:**
- [ ] Desktop sync service
- [ ] Local database

**Week 10:**
- [ ] Web orders tab
- [ ] Order detail view
- [ ] Approval flow

**Week 11:**
- [ ] E2E testing
- [ ] Performance testing
- [ ] Security audit

**Week 12:**
- [ ] Production deployment
- [ ] WASM deployed
- [ ] Workshop setup

**Week 13:**
- [ ] UAT
- [ ] Documentation
- [ ] Launch!

**Week 14:**
- [ ] Referral dashboard
- [ ] Social sharing

**Week 15-16:**
- [ ] UI polish
- [ ] Performance optimization
- [ ] Final launch

---

## 🎯 SUCCESS METRICS

### Technical KPIs
- [ ] Web app load time: <3s (Lighthouse)
- [ ] WASM load time: <5s
- [ ] Desktop sync latency: <30s
- [ ] API response time: <500ms (p95)
- [ ] Uptime: >99.5%

### Business KPIs
- [ ] Conversion rate: >15%
- [ ] Approval rate: >80%
- [ ] Referral usage: >20%
- [ ] Customer satisfaction: >4.5/5

---

## 🚨 RISK MITIGATION

### Critical Risks

**Risk 1: WASM doesn't work on some browsers**
- Mitigation: Fallback to "Liên hệ trực tiếp"
- Detection: User agent check + try-catch

**Risk 2: Nesting takes too long (>30s)**
- Mitigation: Timeout → Manual processing
- Optimization: Simplify algorithm for web

**Risk 3: Desktop app doesn't sync**
- Mitigation: Email notification backup
- Detection: Heartbeat monitoring

**Risk 4: Spam/fake orders**
- Mitigation: Rate limiting + manual review
- Future: Add OTP verification

---

## 📝 NOTES

### Development Environment
- **Node version:** 20.x LTS
- **Rust version:** 1.75+
- **wasm-pack version:** 0.12+
- **Database:** PostgreSQL 15+

### Helpful Commands
```bash
# Web dev
cd web && npm run dev

# WASM build
cd wasm && ./build.sh

# Desktop dev
cd smart-cut-quote && npm run tauri dev

# Database migrations
npx supabase migration new migration_name
npx supabase db push

# Deploy
vercel --prod
```

---

**Kế hoạch này sẽ được cập nhật liên tục trong quá trình thực hiện.**

**Lưu ý:** Timeline có thể linh hoạt tùy theo tiến độ thực tế. Ưu tiên hoàn thành Phase 1-3 trước khi polish.

---

**Version:** 1.0
**Last Updated:** 2025-11-23
**Status:** Ready to Execute 🚀
