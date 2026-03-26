# ✅ CHECKLIST TỔNG HỢP - SMART CUT QUOTE O2O

**Mục đích:** Theo dõi tiến độ từng tuần một cách trực quan

**Cách dùng:** Đánh dấu [x] vào ô checkbox khi hoàn thành task

---

## 🔥 PHASE 1: FOUNDATION & WASM (Tuần 1-4)

### ⏰ Week 1: Setup & Research
**Target Completion:** [    /    /2025]

#### Day 1-2: Infrastructure Setup
- [ ] Tạo Supabase project
- [ ] Chạy database migrations
- [ ] Cấu hình Storage bucket
- [ ] Test connection từ local
- [ ] Create Next.js project với TypeScript + Tailwind
- [ ] Install core dependencies
- [ ] Setup environment variables

#### Day 3-4: WASM Research
- [ ] Study refactor_sparrow_rust codebase
- [ ] Identify nesting logic cần port
- [ ] Test build với wasm-pack
- [ ] Benchmark performance (WASM vs Native)
- [ ] Document build process

#### Day 5: DXF Study
- [ ] Study refactor_dxf_converter_js
- [ ] Plan TypeScript migration strategy
- [ ] List key functions cần port

**Week 1 Deliverables:**
- [ ] Supabase project live
- [ ] Next.js dev server running
- [ ] WASM build script working
- [ ] Research document completed

---

### ⏰ Week 2: WASM Development
**Target Completion:** [    /    /2025]

#### Day 1-3: WASM Project Creation
- [ ] Create `/wasm` folder với Cargo.toml
- [ ] Copy nesting logic từ refactor_sparrow_rust
- [ ] Add wasm-bindgen dependencies
- [ ] Expose functions: parse_dxf, run_nesting, generate_svg
- [ ] Handle errors với Result type
- [ ] Build successfully to WASM

#### Day 4: Optimization
- [ ] Run wasm-pack build --release
- [ ] Optimize với wasm-opt -Oz
- [ ] Measure bundle size (target <3MB)
- [ ] Test load time on 3G
- [ ] Add compression

#### Day 5: Testing
- [ ] Create test HTML page
- [ ] Load WASM module successfully
- [ ] Test với real DXF files
- [ ] Verify SVG output
- [ ] Test trên iOS Safari & Chrome Android
- [ ] Document browser compatibility

**Week 2 Deliverables:**
- [ ] WASM build working (<3MB)
- [ ] Test results documented
- [ ] Build script automated

---

### ⏰ Week 3: DXF Converter Migration
**Target Completion:** [    /    /2025]

#### Day 1-3: TypeScript Port
- [ ] Create `/web/lib/dxf/parser.ts`
- [ ] Port DXF parsing logic
- [ ] Port conversion to JSON
- [ ] Port metadata extraction
- [ ] Add TypeScript types
- [ ] Write unit tests (>80% coverage)

#### Day 4-5: Preview Component
- [ ] Install Three.js
- [ ] Create `<DxfPreview />` component
- [ ] Render DXF entities as 3D lines
- [ ] Add zoom/pan controls
- [ ] Show dimensions overlay
- [ ] Test performance

**Week 3 Deliverables:**
- [ ] DXF parser ported
- [ ] Unit tests passing
- [ ] Preview component working

---

### ⏰ Week 4: Database & API Setup
**Target Completion:** [    /    /2025]

#### Day 1: Supabase Client
- [ ] Create `/web/lib/supabase/client.ts`
- [ ] Setup client-side client
- [ ] Setup server-side client
- [ ] Add TypeScript types
- [ ] Test CRUD operations

#### Day 2-3: API Routes
- [ ] POST /api/orders/create
- [ ] GET /api/orders/[id]
- [ ] GET /api/orders/sync
- [ ] POST /api/referral/validate
- [ ] GET /api/workshop/settings
- [ ] Add Zod validation
- [ ] Error handling
- [ ] Write API docs

#### Day 4-5: Pricing Service
- [ ] Port từ pricingServiceV2.ts
- [ ] Create `/web/lib/pricing/calculator.ts`
- [ ] Implement all calculation functions
- [ ] Add referral discount logic
- [ ] Write unit tests
- [ ] Document formulas

**Week 4 Deliverables:**
- [ ] Supabase client configured
- [ ] 5 API endpoints working
- [ ] Pricing service ported
- [ ] All tests passing

---

## 🌐 PHASE 2: WEB APP MVP (Tuần 5-8)

### ⏰ Week 5: Landing Page & Upload
**Target Completion:** [    /    /2025]

#### Day 1-2: Landing Page
- [ ] Design hero section
- [ ] Build features section
- [ ] Create pricing guide table
- [ ] Add testimonials
- [ ] Build footer
- [ ] Test responsive on mobile

#### Day 3-5: Upload Page
- [ ] Create `/web/app/quote/upload/page.tsx`
- [ ] Build `<FileDropzone />` component
- [ ] Build `<FileList />` component
- [ ] Build `<MaterialSelector />` component
- [ ] Setup Zustand store
- [ ] Implement file validation
- [ ] Upload to Supabase Storage
- [ ] Add DXF preview modal
- [ ] Test multi-file upload

**Week 5 Deliverables:**
- [ ] Landing page responsive
- [ ] Upload page working
- [ ] Files stored in Supabase
- [ ] State management in place

---

### ⏰ Week 6: Processing & Quote Result
**Target Completion:** [    /    /2025]

#### Day 1: Processing Page
- [ ] Create `/web/app/quote/processing/page.tsx`
- [ ] Build loading animation
- [ ] Add progress steps UI
- [ ] Implement timeout handler (30s)
- [ ] Error handling

#### Day 2-3: WASM Integration
- [ ] Create WASM loader utility
- [ ] Implement batch logic (group by material)
- [ ] Call WASM nesting function
- [ ] Handle errors gracefully
- [ ] Store result in Zustand
- [ ] Test with multiple materials

#### Day 4-5: Quote Result Page
- [ ] Create `/web/app/quote/result/page.tsx`
- [ ] Build `<NestingViewer />` component
- [ ] Build `<PriceBreakdown />` component
- [ ] Add utilization badge
- [ ] Implement PDF export (jsPDF)
- [ ] Add CTA buttons
- [ ] Test on mobile

**Week 6 Deliverables:**
- [ ] WASM integration working
- [ ] Nesting visualization done
- [ ] Quote result page complete
- [ ] PDF export working

---

### ⏰ Week 7: Order Submission
**Target Completion:** [    /    /2025]

#### Day 1-2: Contact Form
- [ ] Create `/web/app/quote/submit/page.tsx`
- [ ] Setup React Hook Form + Zod
- [ ] Add name/phone/notes fields
- [ ] Implement validation (Vietnam phone format)
- [ ] Add terms checkbox
- [ ] Style error messages in Vietnamese

#### Day 3-4: Submission Logic
- [ ] Collect data từ Zustand
- [ ] Call POST /api/orders/create
- [ ] Generate order number
- [ ] Update referral stats
- [ ] Create customer referral code
- [ ] Handle errors

#### Day 5: Confirmation Page
- [ ] Create `/web/app/quote/confirmation/page.tsx`
- [ ] Show order number
- [ ] Display referral code
- [ ] Add share buttons (Copy, Facebook, Zalo)
- [ ] Download PDF button
- [ ] "Đặt thêm đơn" button

**Week 7 Deliverables:**
- [ ] Contact form with validation
- [ ] Order submission working
- [ ] Confirmation page complete
- [ ] Referral code generated

---

### ⏰ Week 8: Multi-tenant & Polish
**Target Completion:** [    /    /2025]

#### Day 1-2: Subdomain Routing
- [ ] Setup middleware.ts
- [ ] Extract subdomain from request
- [ ] Query workshop by subdomain
- [ ] Handle 404 for invalid subdomain
- [ ] Test with multiple subdomains

#### Day 3: Workshop Settings
- [ ] Load workshop settings on page load
- [ ] Populate materials from settings
- [ ] Use workshop pricing config
- [ ] Show workshop logo & info
- [ ] Apply markup

#### Day 4-5: Mobile Testing
- [ ] Test all pages on iOS
- [ ] Test all pages on Android
- [ ] Fix layout issues
- [ ] Optimize touch targets (min 44px)
- [ ] Test WASM on mobile
- [ ] Add meta tags (SEO, OG)
- [ ] Test PWA features

**Week 8 Deliverables:**
- [ ] Multi-tenant working
- [ ] Settings integrated
- [ ] Fully responsive
- [ ] Mobile tested

---

## 🔗 PHASE 3: DESKTOP INTEGRATION (Tuần 9-11)

### ⏰ Week 9: Desktop Sync Service
**Target Completion:** [    /    /2025]

#### Day 1: Supabase Client
- [ ] Install @supabase/supabase-js
- [ ] Create `/smart-cut-quote/src/services/supabaseClient.ts`
- [ ] Configure service_role key
- [ ] Test connection

#### Day 2-4: Sync Service
- [ ] Create webOrderSync.ts
- [ ] Implement polling logic (30s interval)
- [ ] Query new orders
- [ ] Show notifications
- [ ] Save orders locally (SQLite)
- [ ] Mark as synced
- [ ] Handle errors
- [ ] Resume on app restart

#### Day 5: Database Migration
- [ ] Create migration 010_web_orders.sql
- [ ] Add web_orders_local table
- [ ] Add indexes
- [ ] Create repository functions
- [ ] Test CRUD operations

**Week 9 Deliverables:**
- [ ] Supabase client configured
- [ ] Sync service working
- [ ] Local database ready
- [ ] Background sync every 30s

---

### ⏰ Week 10: Desktop UI Components
**Target Completion:** [    /    /2025]

#### Day 1-2: Web Orders Tab
- [ ] Add tab to Dashboard
- [ ] Show badge with count
- [ ] Create MUI DataGrid list
- [ ] Add columns (order #, customer, amount, status)
- [ ] Implement filters (status)
- [ ] Add search (name/phone)
- [ ] Sort by date
- [ ] Subscribe to sync events

#### Day 3-5: Order Detail View
- [ ] Create `<WebOrderDetail />` component
- [ ] Display customer info
- [ ] Display referral info (if any)
- [ ] Show files list (reuse Part Library style)
- [ ] Show nesting SVG viewer
- [ ] Show price breakdown
- [ ] Add action buttons:
  - [ ] Re-run nesting
  - [ ] Open healing
  - [ ] Edit pricing
  - [ ] Approve
  - [ ] Reject

**Week 10 Deliverables:**
- [ ] Web Orders tab complete
- [ ] List view working
- [ ] Detail view complete
- [ ] All actions functional

---

### ⏰ Week 11: Testing & Bug Fixes
**Target Completion:** [    /    /2025]

#### Day 1-2: Approval Flow
- [ ] Build approval dialog
- [ ] Convert web order → Quote object
- [ ] Save to desktop database
- [ ] Update cloud status
- [ ] Generate & store PDF
- [ ] Show success notification
- [ ] Test complete flow

#### Day 3-4: E2E Testing
- [ ] Test happy path (customer → desktop)
- [ ] Test referral flow
- [ ] Test multi-tenant isolation
- [ ] Test error scenarios
- [ ] Document bugs found
- [ ] Fix critical bugs

#### Day 5: Performance & Security
- [ ] Run performance tests
- [ ] Check page load times
- [ ] Test WASM performance
- [ ] Test sync latency
- [ ] Security audit checklist
- [ ] Fix vulnerabilities

**Week 11 Deliverables:**
- [ ] Approval flow complete
- [ ] E2E tests passing
- [ ] Bugs fixed
- [ ] Security audit done

---

## 🚀 PHASE 4: TESTING & LAUNCH (Tuần 12-13)

### ⏰ Week 12: Deployment Preparation
**Target Completion:** [    /    /2025]

#### Day 1-2: Production Setup
- [ ] Setup Vercel project
- [ ] Add environment variables
- [ ] Configure custom domain
- [ ] Setup wildcard subdomain DNS
- [ ] Verify SSL certificates
- [ ] Create Supabase production instance
- [ ] Run migrations on prod

#### Day 3: Database Migration
- [ ] Migrate schema to production
- [ ] Seed demo workshop
- [ ] Test connections
- [ ] Setup daily backups
- [ ] Setup monitoring

#### Day 4: WASM Deployment
- [ ] Build optimized WASM
- [ ] Upload to Vercel
- [ ] Test loading on prod
- [ ] Verify compression

#### Day 5: Admin Setup
- [ ] Create workshop setup script
- [ ] Test with demo data
- [ ] Document process
- [ ] Create first real workshop

**Week 12 Deliverables:**
- [ ] Production environment live
- [ ] Database migrated
- [ ] WASM deployed
- [ ] Demo workshop created

---

### ⏰ Week 13: Launch & Monitoring
**Target Completion:** [    /    /2025]

#### Day 1-3: UAT
- [ ] Get real workshop to test
- [ ] Upload real DXF files
- [ ] Submit real orders
- [ ] Test desktop sync
- [ ] Verify pricing accuracy
- [ ] Test on real devices
- [ ] Collect feedback
- [ ] Implement feedback

#### Day 4: Documentation
- [ ] Write user guide (customer)
- [ ] Write desktop guide (sale)
- [ ] Write admin setup guide
- [ ] Write API documentation
- [ ] Write troubleshooting guide
- [ ] Create FAQ

#### Day 5: Launch
- [ ] Setup error tracking (Sentry)
- [ ] Setup analytics
- [ ] Create monitoring dashboard
- [ ] Setup alerts
- [ ] Prepare rollback plan
- [ ] **GO LIVE!** 🚀

**Week 13 Deliverables:**
- [ ] UAT completed
- [ ] Documentation complete
- [ ] Monitoring active
- [ ] Production launched

---

## 🎨 PHASE 5: REFERRAL & POLISH (Tuần 14-16)

### ⏰ Week 14: Referral Enhancement
**Target Completion:** [    /    /2025]

#### Day 1-3: Referral Dashboard
- [ ] Create Settings > Referral tab
- [ ] Show top referrers leaderboard
- [ ] Display total discount given
- [ ] Show conversion rate
- [ ] Add export report function
- [ ] Test analytics

#### Day 4-5: Social Sharing
- [ ] Optimize Facebook share (OG tags)
- [ ] Add Zalo share deep link
- [ ] Generate QR code for offline
- [ ] Track sharing analytics
- [ ] A/B test share messages

**Week 14 Deliverables:**
- [ ] Referral dashboard complete
- [ ] Social sharing optimized
- [ ] Analytics tracking

---

### ⏰ Week 15-16: Polish & Optimization
**Target Completion:** [    /    /2025]

#### Week 15: UI/UX Polish
- [ ] Standardize loading states
- [ ] Improve error messages
- [ ] Add success animations
- [ ] Optimize mobile gestures
- [ ] Accessibility audit (a11y)
- [ ] Fix UI inconsistencies

#### Week 16: Performance
- [ ] Implement code splitting
- [ ] Optimize images (Next/Image)
- [ ] Lazy load WASM
- [ ] Optimize database queries
- [ ] Implement caching
- [ ] Final performance testing

#### Final Testing
- [ ] Complete regression testing
- [ ] Fix remaining bugs
- [ ] Prepare marketing materials
- [ ] Announce to workshops
- [ ] **CELEBRATE!** 🎉

**Week 15-16 Deliverables:**
- [ ] Polished UI/UX
- [ ] Optimized performance
- [ ] Final bugs fixed
- [ ] Public launch ready

---

## 🎯 OVERALL PROGRESS

### Phase Completion Status

- [ ] **Phase 1: Foundation & WASM** (0/4 weeks) - 0%
  - [ ] Week 1: Setup & Research
  - [ ] Week 2: WASM Development
  - [ ] Week 3: DXF Converter
  - [ ] Week 4: Database & API

- [ ] **Phase 2: Web App MVP** (0/4 weeks) - 0%
  - [ ] Week 5: Landing & Upload
  - [ ] Week 6: Processing & Result
  - [ ] Week 7: Order Submission
  - [ ] Week 8: Multi-tenant

- [ ] **Phase 3: Desktop Integration** (0/3 weeks) - 0%
  - [ ] Week 9: Sync Service
  - [ ] Week 10: UI Components
  - [ ] Week 11: Testing

- [ ] **Phase 4: Testing & Launch** (0/2 weeks) - 0%
  - [ ] Week 12: Deployment
  - [ ] Week 13: Launch

- [ ] **Phase 5: Referral & Polish** (0/3 weeks) - 0%
  - [ ] Week 14: Referral
  - [ ] Week 15-16: Polish

### Overall Project Completion: 0% ████░░░░░░░░░░░░░░░░ (0/16 weeks)

---

## 📊 KEY MILESTONES

- [ ] **Milestone 1:** WASM POC Working (End of Week 2)
- [ ] **Milestone 2:** Web MVP Complete (End of Week 8)
- [ ] **Milestone 3:** Desktop Sync Working (End of Week 11)
- [ ] **Milestone 4:** Production Launch (End of Week 13)
- [ ] **Milestone 5:** Public Launch (End of Week 16)

---

## 🚨 BLOCKERS & RISKS

### Current Blockers
_List any blockers here as they arise_

- [ ] None yet

### Risk Register
- [ ] WASM browser compatibility issue → Mitigation: Fallback UI
- [ ] Nesting timeout on complex files → Mitigation: Progressive optimization
- [ ] Desktop sync reliability → Mitigation: Email backup notifications
- [ ] Spam orders → Mitigation: Rate limiting + manual review

---

## 📝 NOTES & LEARNINGS

### Week Notes
_Add weekly retrospective notes here_

**Week 1:**
-

**Week 2:**
-

---

## 🏆 ACHIEVEMENTS

### Completed Tasks
- [x] Kế hoạch tổng quan completed
- [x] Kế hoạch thực thi completed
- [x] Database schema designed
- [x] Checklist created

### Team Wins
_Celebrate small wins here!_

-

---

**Last Updated:** 2025-11-23
**Next Review:** _Set date for next progress review_

---

_Hãy cập nhật checklist này hàng ngày để tracking tiến độ!_ ✅
