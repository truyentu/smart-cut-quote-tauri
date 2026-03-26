# Smart Cut Quote - Web App

Web application cho phép khách hàng tự phục vụ báo giá cắt laser online.

## 🚀 Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Setup Environment Variables

Copy `.env.example` thành `.env.local`:

```bash
cp .env.example .env.local
```

Điền thông tin Supabase của bạn vào `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGc...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGc...
```

### 3. Run Development Server

```bash
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000) trong browser.

## 📁 Project Structure

```
web/
├── src/
│   ├── app/                # Next.js App Router
│   │   ├── layout.tsx      # Root layout
│   │   ├── page.tsx        # Landing page
│   │   ├── globals.css     # Global styles
│   │   └── quote/          # Quote flow pages (TODO)
│   ├── components/         # React components (TODO)
│   └── lib/                # Utilities & services
│       ├── supabase/       # Supabase client
│       ├── dxf/            # DXF parsing (TODO)
│       ├── pricing/        # Pricing logic (TODO)
│       └── wasm/           # WASM loader (TODO)
├── public/
│   └── wasm/               # WASM files (TODO)
├── package.json
├── tsconfig.json
├── next.config.js
└── tailwind.config.ts
```

## 🛠️ Tech Stack

- **Framework:** Next.js 15 (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Database:** Supabase (PostgreSQL)
- **State:** Zustand
- **Forms:** React Hook Form + Zod
- **3D:** Three.js (DXF preview)
- **PDF:** jsPDF
- **Nesting:** WASM (Rust compiled)

## 📝 Development Roadmap

Xem chi tiết trong `/o2o-project-plan/02-KE-HOACH-THUC-THI.md`

### Phase 1: Foundation (Week 1-4)
- [x] Next.js setup
- [x] Supabase client
- [ ] WASM integration
- [ ] DXF converter

### Phase 2: Web MVP (Week 5-8)
- [ ] Landing page
- [ ] Upload flow
- [ ] Quote result
- [ ] Order submission

### Phase 3: Desktop Integration (Week 9-11)
- [ ] Sync service
- [ ] Desktop UI
- [ ] Approval flow

## 🧪 Available Scripts

```bash
# Development
npm run dev        # Start dev server

# Production
npm run build      # Build for production
npm start          # Start production server

# Linting
npm run lint       # Run ESLint
```

## 🔧 Configuration Files

- **next.config.js**: Next.js configuration (WASM support)
- **tsconfig.json**: TypeScript configuration
- **tailwind.config.ts**: Tailwind CSS configuration
- **.env.local**: Environment variables (not committed)

## 📚 Key Libraries

```json
{
  "@supabase/supabase-js": "Database client",
  "zustand": "State management",
  "zod": "Schema validation",
  "react-hook-form": "Form handling",
  "jspdf": "PDF generation",
  "three": "3D visualization"
}
```

## 🔒 Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | ✅ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key | ✅ |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret service role key | ✅ |
| `NEXT_PUBLIC_APP_URL` | App base URL | ⚠️ Production only |

## 🚨 Important Notes

- **Never commit** `.env.local` or any file containing secrets
- **Always use** `NEXT_PUBLIC_` prefix for client-side env vars
- **Service role key** should only be used in API routes (server-side)

## 🐛 Troubleshooting

### "Missing Supabase environment variables"

Make sure you have `.env.local` with correct values:
```bash
cp .env.example .env.local
# Edit .env.local with your Supabase credentials
```

### WASM not loading

Check `next.config.js` has WASM support:
```js
config.experiments = {
  asyncWebAssembly: true,
};
```

### Supabase connection error

1. Check your Supabase project is running
2. Verify API keys in `.env.local`
3. Check network/firewall settings

## 📖 Documentation

- [Next.js Docs](https://nextjs.org/docs)
- [Supabase Docs](https://supabase.com/docs)
- [Tailwind CSS Docs](https://tailwindcss.com/docs)
- [Project Plan](../o2o-project-plan/README.md)

## 🤝 Contributing

1. Create feature branch from `develop`
2. Make changes
3. Test thoroughly
4. Submit PR with description

## 📄 License

Private project for Smart Cut Quote.

---

**Status:** 🚧 In Development - Phase 1 (Week 1)
