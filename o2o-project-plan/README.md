# 📁 O2O PROJECT PLAN - SMART CUT QUOTE

Đây là thư mục chứa toàn bộ kế hoạch cho dự án **O2O (Online-to-Offline) Extension** của Smart Cut Quote.

---

## 📚 TÀI LIỆU TRONG FOLDER NÀY

### 1. [01-KE-HOACH-TONG-QUAN.md](./01-KE-HOACH-TONG-QUAN.md)
**Kế hoạch Tổng quan - Blueprint chính của dự án**

Bao gồm:
- 🎯 Mục tiêu chiến lược
- 🏗️ Kiến trúc hệ thống chi tiết
- 📊 Database schema overview
- 🔄 User flow (Customer & Desktop App)
- 🛠️ Technology stack
- 🎯 Referral program design
- 🔐 Security & Performance strategy

**Đọc file này trước để hiểu tổng thể dự án!**

---

### 2. [02-KE-HOACH-THUC-THI.md](./02-KE-HOACH-THUC-THI.md)
**Kế hoạch Thực thi - Roadmap chi tiết từng tuần**

Bao gồm:
- 📅 Timeline 16 tuần (4 tháng)
- 5 Phases với tasks cụ thể
- ✅ Checklist cho mỗi task
- 🎯 Deliverables rõ ràng
- 🚨 Risk mitigation
- 📊 Success metrics

**Sử dụng file này để tracking tiến độ!**

---

### 3. [03-DATABASE-SCHEMA.sql](./03-DATABASE-SCHEMA.sql)
**Database Schema - SQL script đầy đủ**

Bao gồm:
- 📋 4 bảng chính: workshops, web_orders, referral_codes, sync_logs
- 🔍 Indexes tối ưu
- ⚙️ Functions & Triggers
- 📊 Views hữu ích
- 🌱 Seed data (demo workshop)
- 🧹 Maintenance queries

**Chạy file này để setup database!**

---

### 4. Các File Bổ Sung (Sẽ Tạo Khi Thực Thi)

Trong quá trình thực hiện, sẽ có thêm:

- **04-API-SPECIFICATION.md** - API endpoints documentation
- **05-DEPLOYMENT-GUIDE.md** - Hướng dẫn deploy production
- **06-TESTING-PLAN.md** - Test cases & scenarios
- **07-USER-GUIDE.md** - Hướng dẫn người dùng

---

## 🚀 BẮT ĐẦU NHƯ THẾ NÀO?

### Bước 1: Đọc Hiểu
1. Đọc [01-KE-HOACH-TONG-QUAN.md](./01-KE-HOACH-TONG-QUAN.md) để nắm big picture
2. Đọc [02-KE-HOACH-THUC-THI.md](./02-KE-HOACH-THUC-THI.md) để hiểu roadmap

### Bước 2: Setup Environment
```bash
# 1. Clone repo (nếu chưa có)
git clone <repo-url>
cd smart-cut-quote-tauri

# 2. Setup Supabase
# - Tạo account tại supabase.com
# - Tạo project mới
# - Chạy migrations từ 03-DATABASE-SCHEMA.sql

# 3. Setup Next.js project
cd web
npm install
cp .env.example .env.local
# Edit .env.local với Supabase credentials

# 4. Setup WASM project
cd ../wasm
cargo build --release
```

### Bước 3: Bắt Đầu Phase 1
Theo checklist trong [02-KE-HOACH-THUC-THI.md](./02-KE-HOACH-THUC-THI.md):
- Week 1: Setup & Research
- Week 2: WASM Development
- ...

---

## 📊 CẤU TRÚC DỰ ÁN SAU KHI HOÀN THÀNH

```
smart-cut-quote-tauri/
├── o2o-project-plan/          # 📁 Folder này (Documentation)
│   ├── README.md
│   ├── 01-KE-HOACH-TONG-QUAN.md
│   ├── 02-KE-HOACH-THUC-THI.md
│   ├── 03-DATABASE-SCHEMA.sql
│   └── ... (more docs)
│
├── web/                       # 🆕 Next.js Web App
│   ├── app/
│   ├── components/
│   ├── lib/
│   └── public/
│
├── wasm/                      # 🆕 WASM Rust Project
│   ├── src/
│   └── Cargo.toml
│
├── supabase/                  # 🆕 Supabase Config
│   └── migrations/
│
└── smart-cut-quote/          # ✅ Existing Desktop App
    ├── src/
    └── src-tauri/
```

---

## 🎯 MỤC TIÊU CHÍNH

### Technical Goals
- ✅ WASM nesting engine hoạt động trên browser
- ✅ Multi-tenant qua subdomain
- ✅ Desktop sync tự động (<30s latency)
- ✅ Mobile-responsive web app

### Business Goals
- ✅ Khách hàng tự phục vụ báo giá 24/7
- ✅ Giảm workload cho Sale
- ✅ Tăng conversion nhờ UX tốt
- ✅ Viral growth qua Referral Program

---

## 📈 PROGRESS TRACKING

### Current Status: 🔴 Planning Phase

**Completed:**
- [x] Kế hoạch tổng quan
- [x] Kế hoạch thực thi
- [x] Database schema design

**Next Steps:**
- [ ] Setup Supabase project
- [ ] Create Next.js boilerplate
- [ ] WASM POC (Proof of Concept)

**Timeline:**
- Start Date: 2025-11-23
- Target Launch: 2026-03-23 (4 tháng)

---

## 🤝 TEAM & ROLES

### Development Team
- **Full-stack Developer:** Web App + WASM + Desktop Integration
- **Optional:** UX/UI Designer (Phase 5 - Polish)

### Stakeholders
- **Product Owner:** Define business requirements
- **Workshop Owner:** UAT testing partner

---

## 📝 DEVELOPMENT WORKFLOW

### Git Branching Strategy
```
main
├── develop
│   ├── feature/web-app-upload
│   ├── feature/wasm-nesting
│   ├── feature/desktop-sync
│   └── ...
└── hotfix/*
```

### Commit Convention
```
feat: Add file upload component
fix: Fix WASM timeout issue
docs: Update API documentation
test: Add e2e tests for order flow
chore: Update dependencies
```

### PR Review Checklist
- [ ] Code follows style guide
- [ ] Tests added/updated
- [ ] Documentation updated
- [ ] No console.log/debugger
- [ ] Performance impact considered

---

## 🐛 TROUBLESHOOTING

### Common Issues

**Issue 1: WASM không load**
- Check browser compatibility
- Verify WASM file path
- Check Content-Security-Policy headers

**Issue 2: Desktop không sync**
- Verify Supabase credentials
- Check network connectivity
- Review sync_logs table

**Issue 3: Subdomain không route**
- Check DNS configuration
- Verify Vercel domain settings
- Review middleware.ts logic

**Issue 4: Pricing không khớp**
- Compare workshop settings
- Check pricing calculation logic
- Verify markup percentages

---

## 📚 RESOURCES & REFERENCES

### Documentation
- [Next.js Docs](https://nextjs.org/docs)
- [Supabase Docs](https://supabase.com/docs)
- [wasm-bindgen Guide](https://rustwasm.github.io/wasm-bindgen/)
- [Tauri Docs](https://tauri.app/v1/guides/)

### Tutorials
- [Building WASM with Rust](https://rustwasm.github.io/book/)
- [Multi-tenant with Supabase](https://supabase.com/blog/tags/multi-tenant)
- [Next.js Subdomain Routing](https://vercel.com/guides/wildcard-subdomains)

### Tools
- [Supabase CLI](https://supabase.com/docs/guides/cli)
- [wasm-pack](https://rustwasm.github.io/wasm-pack/)
- [Vercel CLI](https://vercel.com/docs/cli)

---

## 🔒 SECURITY NOTES

### Sensitive Information
**NEVER commit:**
- `.env` files
- Supabase service_role key
- API keys
- Customer data

**Always:**
- Use `.env.example` for templates
- Store secrets in Vercel/Tauri env
- Enable RLS on Supabase (Phase 2)
- Sanitize user inputs

---

## 🎉 MILESTONES

### Phase 1: Foundation (Week 1-4)
- [ ] WASM POC working
- [ ] Database setup complete
- [ ] Basic API routes

### Phase 2: Web MVP (Week 5-8)
- [ ] Customer can upload & get quote
- [ ] Multi-tenant working
- [ ] Mobile responsive

### Phase 3: Desktop Integration (Week 9-11)
- [ ] Sync working
- [ ] Approval flow complete
- [ ] E2E testing done

### Phase 4: Launch (Week 12-13)
- [ ] Production deployed
- [ ] UAT completed
- [ ] First customer onboarded

### Phase 5: Polish (Week 14-16)
- [ ] Referral system live
- [ ] Performance optimized
- [ ] Public launch 🚀

---

## 📞 SUPPORT

### Questions?
- Check documentation first
- Review relevant plan files
- Search GitHub issues
- Ask in team chat

### Feedback
- Report bugs: [GitHub Issues]
- Suggest features: [Discussions]
- Contribute: [Pull Requests]

---

## 📄 LICENSE & CREDITS

**Project:** Smart Cut Quote O2O Extension
**Created:** 2025-11-23
**Version:** 1.0
**Status:** In Planning

**Credits:**
- Original Smart Cut Quote: [Link to existing project]
- WASM Nesting Engine: Based on Sparrow + Jagua-rs
- DXF Converter: Refactored from existing codebase

---

## ✨ VISION

> "Democratize laser cutting quotation - Make it instant, accurate, and accessible to everyone, anywhere, anytime."

**Goal:** Mỗi xưởng cắt laser tại Việt Nam đều có thể có website báo giá tự động, giúp tăng doanh thu và giảm chi phí vận hành.

---

**Happy Coding! 🚀**

_Last Updated: 2025-11-23_
