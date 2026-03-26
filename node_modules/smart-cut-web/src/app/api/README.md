# API Routes

Next.js API routes for the web application.

## 📚 Available Endpoints

### Workshop Settings

**GET /api/workshop/settings**

Get workshop configuration by subdomain.

**Query Params:**
- `subdomain` (required): Workshop subdomain (e.g., "xuong1")

**Response:**
```json
{
  "success": true,
  "workshop": {
    "id": "uuid",
    "subdomain": "xuong1",
    "name": "Xưởng ABC",
    "logoUrl": "https://...",
    "settings": {
      "materials": [...],
      "operations": [...],
      "pricing": {...},
      "referral": {...}
    }
  }
}
```

**Example:**
```typescript
const response = await fetch('/api/workshop/settings?subdomain=xuong1');
const data = await response.json();
```

---

### Create Order

**POST /api/orders/create**

Create a new web order from customer.

**Request Body:**
```json
{
  "workshopId": "uuid",
  "customerName": "Nguyễn Văn A",
  "customerPhone": "0901234567",
  "customerNotes": "Ghi chú...",
  "files": [...],
  "nestingResult": {...},
  "pricing": {...},
  "referralCode": "XUONG1-NGUYEN-VAN-B"
}
```

**Response:**
```json
{
  "success": true,
  "order": {
    "id": "uuid",
    "orderNumber": "WO-0001",
    "status": "pending",
    "createdAt": "2024-01-01T00:00:00Z"
  },
  "referralCode": "XUONG1-NGUYEN-VAN-A"
}
```

**Features:**
- Validates phone number format
- Generates unique order number
- Processes referral discount
- Creates referral code for customer
- Updates referral usage stats

---

### Sync Orders (Desktop App)

**GET /api/orders/sync**

Get new orders for desktop app to sync.

**Query Params:**
- `workshopId` (required): Workshop UUID
- `since` (optional): ISO timestamp to filter new orders

**Response:**
```json
{
  "success": true,
  "orders": [...],
  "count": 5
}
```

**POST /api/orders/sync**

Mark orders as synced to desktop.

**Request Body:**
```json
{
  "orderIds": ["uuid1", "uuid2", ...]
}
```

**Response:**
```json
{
  "success": true,
  "updated": 2
}
```

---

### Validate Referral

**POST /api/referral/validate**

Validate a referral code and get discount.

**Request Body:**
```json
{
  "code": "XUONG1-NGUYEN-VAN-A",
  "workshopId": "uuid"
}
```

**Response (Valid):**
```json
{
  "success": true,
  "valid": true,
  "discountPercentage": 5,
  "customerName": "Nguyễn Văn A",
  "message": "Mã giới thiệu hợp lệ! Bạn được giảm 5%"
}
```

**Response (Invalid):**
```json
{
  "success": true,
  "valid": false,
  "discountPercentage": 0,
  "message": "Mã giới thiệu không hợp lệ"
}
```

---

## 🔐 Security

All API routes use **server-side Supabase client** with `service_role` key:
- Client-side cannot access sensitive data
- Row-level security can be added in Phase 2
- API keys never exposed to browser

**Rate Limiting:**
- TODO: Add rate limiting middleware (Phase 2)
- Suggested: 10 requests/minute per IP

---

## 🧪 Testing

### Manual Testing

```bash
# Get workshop settings
curl http://localhost:3000/api/workshop/settings?subdomain=demo

# Create order
curl -X POST http://localhost:3000/api/orders/create \
  -H "Content-Type: application/json" \
  -d '{"workshopId":"xxx","customerName":"Test","customerPhone":"0901234567",...}'

# Validate referral
curl -X POST http://localhost:3000/api/referral/validate \
  -H "Content-Type: application/json" \
  -d '{"code":"DEMO-TEST","workshopId":"xxx"}'
```

### Integration Testing

```typescript
// Example test
describe('API Routes', () => {
  it('should get workshop settings', async () => {
    const res = await fetch('/api/workshop/settings?subdomain=demo');
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.workshop).toBeDefined();
  });
});
```

---

## 📝 Error Handling

All routes return consistent error format:

```json
{
  "error": "Error description",
  "message": "Detailed error message"
}
```

**HTTP Status Codes:**
- `200` - Success
- `400` - Bad Request (validation error)
- `404` - Not Found
- `500` - Internal Server Error

---

## 🔄 Workflow

### Customer Order Flow

```
1. User visits website
   ↓
2. GET /api/workshop/settings (load materials, pricing)
   ↓
3. User uploads DXF, configures, sees quote
   ↓
4. POST /api/referral/validate (optional)
   ↓
5. POST /api/orders/create
   ↓
6. Order saved to database
```

### Desktop Sync Flow

```
1. Desktop app polls every 30s
   ↓
2. GET /api/orders/sync?workshopId=xxx
   ↓
3. Desktop downloads new orders
   ↓
4. POST /api/orders/sync (mark as synced)
   ↓
5. Desktop shows orders to sale team
```

---

## 🚀 Future Enhancements

### Phase 2
- [ ] Add authentication (API keys)
- [ ] Add rate limiting
- [ ] Add request logging
- [ ] Add Sentry error tracking

### Phase 3
- [ ] WebSocket for real-time sync
- [ ] File upload endpoint (separate from order)
- [ ] PDF generation endpoint
- [ ] Email notification endpoint

---

**Status:** ✅ Complete (Week 1)
**Next:** Connect to Zustand store & UI components
