# Customer Self-Service Portal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing Next.js web app (`web/`) into a customer-facing portal where customers can: upload DXF files, get instant WASM-based nesting quotes, track their order status, and view quote history. Each workshop gets a branded subdomain.

**Architecture:** The web app already has the core infrastructure (WASM nesting, Supabase backend, file upload, pricing). This plan adds: customer authentication (Supabase Auth), order history page, order status tracking, and connects it to the desktop app's production tracking data via Supabase sync.

**Tech Stack:** Next.js 15 (existing), Supabase Auth (new), Zustand (existing), WASM nesting (existing), Tailwind CSS (existing)

---

## File Structure

```
web/src/
├── app/
│   ├── auth/
│   │   ├── login/page.tsx                   # NEW - Customer login
│   │   ├── register/page.tsx                # NEW - Customer registration
│   │   └── callback/route.ts                # NEW - OAuth callback
│   ├── orders/
│   │   ├── page.tsx                         # NEW - Order history list
│   │   └── [id]/page.tsx                    # NEW - Order detail + status
│   ├── profile/
│   │   └── page.tsx                         # NEW - Customer profile
│   ├── quote/
│   │   └── (existing pages)                 # MODIFY - Connect to auth
│   ├── layout.tsx                           # MODIFY - Add auth provider + nav
│   └── page.tsx                             # MODIFY - Add auth-aware landing
├── components/
│   ├── Auth/
│   │   ├── AuthProvider.tsx                 # NEW - Supabase auth context
│   │   ├── LoginForm.tsx                    # NEW - Phone/email login form
│   │   └── ProtectedRoute.tsx              # NEW - Auth guard wrapper
│   ├── Orders/
│   │   ├── OrderList.tsx                    # NEW - Orders table with status
│   │   ├── OrderStatusBadge.tsx            # NEW - Status badge component
│   │   └── OrderTimeline.tsx               # NEW - Order status timeline
│   ├── Layout/
│   │   ├── Navbar.tsx                       # NEW - Top navigation bar
│   │   └── Footer.tsx                       # NEW - Footer with workshop info
│   └── Upload/                              # (existing)
├── lib/
│   ├── supabase/
│   │   ├── client.ts                        # MODIFY - Add auth methods
│   │   └── types.ts                         # MODIFY - Add auth types
│   └── auth/
│       └── useAuth.ts                       # NEW - Auth hook
├── stores/
│   └── quoteStore.ts                        # MODIFY - Add auth state
│   └── orderStore.ts                        # NEW - Order history state
├── middleware.ts                             # MODIFY - Add auth middleware
```

---

### Task 1: Supabase Auth Setup

**Files:**
- Modify: `web/src/lib/supabase/client.ts`
- Create: `web/src/lib/auth/useAuth.ts`
- Create: `web/src/components/Auth/AuthProvider.tsx`

- [ ] **Step 1: Extend Supabase client with auth**

Add auth helper functions to existing client:
```typescript
// In client.ts:
export async function signInWithPhone(phone: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({ phone });
  if (error) throw error;
}

export async function verifyOtp(phone: string, token: string): Promise<void> {
  const { error } = await supabase.auth.verifyOtp({
    phone, token, type: 'sms'
  });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

export function getSession() {
  return supabase.auth.getSession();
}

export function onAuthStateChange(callback: (event: string, session: any) => void) {
  return supabase.auth.onAuthStateChange(callback);
}
```

- [ ] **Step 2: Create useAuth hook**

```typescript
/**
 * useAuth Hook - Manages customer authentication state
 */
import { useState, useEffect, useCallback } from 'react';
import { getSession, onAuthStateChange, signInWithPhone, verifyOtp, signOut } from '@/lib/supabase/client';

export interface AuthUser {
  id: string;
  phone?: string;
  email?: string;
}

export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check existing session
    getSession().then(({ data }) => {
      if (data.session?.user) {
        setUser({
          id: data.session.user.id,
          phone: data.session.user.phone,
          email: data.session.user.email,
        });
      }
      setLoading(false);
    });

    // Listen for auth changes
    const { data: { subscription } } = onAuthStateChange((event, session) => {
      if (session?.user) {
        setUser({
          id: session.user.id,
          phone: session.user.phone,
          email: session.user.email,
        });
      } else {
        setUser(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  return {
    user,
    loading,
    isAuthenticated: !!user,
    signIn: signInWithPhone,
    verifyOtp,
    signOut: useCallback(async () => {
      await signOut();
      setUser(null);
    }, []),
  };
}
```

- [ ] **Step 3: Create AuthProvider**

React context wrapper that provides auth state to all children. Wrap the root layout with this.

- [ ] **Step 4: Commit**

```bash
git add web/src/lib/supabase/client.ts web/src/lib/auth/ web/src/components/Auth/
git commit -m "feat(portal): add Supabase auth with phone OTP login"
```

---

### Task 2: Login & Registration Pages

**Files:**
- Create: `web/src/app/auth/login/page.tsx`
- Create: `web/src/app/auth/register/page.tsx`
- Create: `web/src/app/auth/callback/route.ts`
- Create: `web/src/components/Auth/LoginForm.tsx`
- Create: `web/src/components/Auth/ProtectedRoute.tsx`

- [ ] **Step 1: Create LoginForm component**

Phone number input with OTP verification:
1. Enter phone → "Gửi mã OTP" button
2. Enter 6-digit OTP → "Xác nhận" button
3. On success → redirect to /quote or /orders

Clean, minimal design matching workshop branding.

- [ ] **Step 2: Create login page**

```typescript
// web/src/app/auth/login/page.tsx
'use client';
import LoginForm from '@/components/Auth/LoginForm';

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="max-w-md w-full">
        <h1 className="text-2xl font-bold text-center mb-6">Đăng nhập</h1>
        <LoginForm />
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Create ProtectedRoute wrapper**

```typescript
// Checks auth state, redirects to /auth/login if not authenticated
'use client';
import { useAuth } from '@/lib/auth/useAuth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push('/auth/login');
    }
  }, [isAuthenticated, loading, router]);

  if (loading) return <div>Loading...</div>;
  if (!isAuthenticated) return null;
  return <>{children}</>;
}
```

- [ ] **Step 4: Commit**

```bash
git add web/src/app/auth/ web/src/components/Auth/
git commit -m "feat(portal): add login/register pages with phone OTP"
```

---

### Task 3: Navigation & Layout

**Files:**
- Create: `web/src/components/Layout/Navbar.tsx`
- Create: `web/src/components/Layout/Footer.tsx`
- Modify: `web/src/app/layout.tsx`

- [ ] **Step 1: Create Navbar**

Top navigation bar with:
- Workshop logo/name (from workshopSettings)
- Links: Báo giá mới | Đơn hàng | Hồ sơ
- Auth: Login button or user avatar with dropdown (Profile, Logout)
- Mobile-responsive (hamburger menu)

- [ ] **Step 2: Create Footer**

Simple footer with workshop contact info, powered-by branding.

- [ ] **Step 3: Update layout.tsx**

Wrap with `<AuthProvider>`, add `<Navbar>` and `<Footer>`.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/Layout/ web/src/app/layout.tsx
git commit -m "feat(portal): add responsive Navbar and Footer with auth integration"
```

---

### Task 4: Order History Page

**Files:**
- Create: `web/src/app/orders/page.tsx`
- Create: `web/src/components/Orders/OrderList.tsx`
- Create: `web/src/components/Orders/OrderStatusBadge.tsx`
- Create: `web/src/stores/orderStore.ts`

- [ ] **Step 1: Create orderStore**

```typescript
// Zustand store for customer's order history
interface OrderState {
  orders: CustomerOrder[];
  loading: boolean;
  loadOrders: (customerId: string) => Promise<void>;
}

interface CustomerOrder {
  id: string;
  orderNumber: string;
  status: 'pending' | 'confirmed' | 'in_production' | 'completed' | 'shipped';
  totalAmount: number;
  fileCount: number;
  createdAt: string;
  estimatedCompletion?: string;
}
```

- [ ] **Step 2: Create OrderStatusBadge**

Colored badge: pending=gray, confirmed=blue, in_production=orange, completed=green, shipped=purple.

- [ ] **Step 3: Create OrderList**

Table/card list of orders with: order number, date, status badge, total, file count, "View Details" link.

- [ ] **Step 4: Create orders page**

Protected page showing `<OrderList>` with the customer's orders fetched from Supabase.

- [ ] **Step 5: Commit**

```bash
git add web/src/app/orders/ web/src/components/Orders/ web/src/stores/orderStore.ts
git commit -m "feat(portal): add order history page with status tracking"
```

---

### Task 5: Order Detail Page

**Files:**
- Create: `web/src/app/orders/[id]/page.tsx`
- Create: `web/src/components/Orders/OrderTimeline.tsx`

- [ ] **Step 1: Create OrderTimeline**

Vertical timeline showing order status progression:
```
✅ Đã đặt hàng     - 20/03/2026 14:30
✅ Đã xác nhận      - 20/03/2026 15:00
🔄 Đang sản xuất    - 21/03/2026 08:00
⏳ Kiểm tra chất lượng
⏳ Hoàn thành
⏳ Giao hàng
```

- [ ] **Step 2: Create order detail page**

Shows:
- Order header (number, date, status)
- OrderTimeline
- Parts list with quantities
- Pricing summary
- Download quote PDF button
- Contact workshop button

- [ ] **Step 3: Commit**

```bash
git add web/src/app/orders/\[id\]/ web/src/components/Orders/OrderTimeline.tsx
git commit -m "feat(portal): add order detail page with status timeline"
```

---

### Task 6: Customer Profile Page

**Files:**
- Create: `web/src/app/profile/page.tsx`

- [ ] **Step 1: Create profile page**

Protected page showing:
- Customer info (name, phone, email) - editable
- Order statistics (total orders, total spent)
- Logout button
- Save changes button (updates Supabase user metadata)

- [ ] **Step 2: Commit**

```bash
git add web/src/app/profile/
git commit -m "feat(portal): add customer profile page"
```

---

### Task 7: Connect Quote Flow to Auth

**Files:**
- Modify: `web/src/app/quote/submit/page.tsx`
- Modify: `web/src/stores/quoteStore.ts`
- Modify: `web/src/middleware.ts`

- [ ] **Step 1: Auto-fill customer info from auth**

When authenticated user creates a quote:
- Auto-fill customer name, phone from auth user
- Link order to user's auth ID in Supabase

- [ ] **Step 2: Allow guest quotes (optional)**

Guests can still get quotes but need to register/login to submit orders.
Middleware logic:
- `/quote` → Public (anyone can start a quote)
- `/quote/submit` → Protected (must login to submit)
- `/orders/*` → Protected
- `/profile` → Protected

- [ ] **Step 3: Update middleware.ts**

```typescript
// Add auth check for protected routes
const protectedPaths = ['/quote/submit', '/orders', '/profile'];
```

- [ ] **Step 4: Commit**

```bash
git add web/src/app/quote/ web/src/stores/quoteStore.ts web/src/middleware.ts
git commit -m "feat(portal): connect quote flow to auth, allow guest quotes with login-to-submit"
```

---

### Task 8: Desktop ↔ Web Sync via Supabase

**Files:**
- Modify: `web/src/app/api/orders/sync/route.ts`
- Create: Supabase function/trigger (documented, not code)

- [ ] **Step 1: Document sync architecture**

The sync between desktop app and web portal works via Supabase:
1. Web portal creates orders → Supabase `orders` table
2. Desktop app syncs orders on startup (existing sync API)
3. Desktop app updates production status → Supabase
4. Web portal reads production status for order tracking

Key tables in Supabase:
- `workshops` - Workshop registration and settings
- `orders` - Customer orders (from web portal)
- `order_status_updates` - Production status changes (from desktop)

- [ ] **Step 2: Implement status sync endpoint**

In the existing `/api/orders/sync` route, add ability to read status updates from desktop app:
```typescript
// GET: Fetch order status updates for a customer's orders
// The desktop app pushes status changes to Supabase
// The web app reads them to show current production status
```

- [ ] **Step 3: Commit**

```bash
git add web/src/app/api/
git commit -m "feat(portal): document and implement desktop-web sync for production status"
```

---

### Task 9: Build & Test

- [ ] **Step 1: Install any new dependencies**

```bash
cd e:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/web
npm install
```

- [ ] **Step 2: Build verification**

```bash
npm run build
```

- [ ] **Step 3: Fix build errors**

- [ ] **Step 4: Test locally**

```bash
npm run dev
# Visit: http://localhost:3000
# Test: Login flow, quote flow, order history
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(portal): build verification and fixes"
```
