-- =====================================================
-- SEED DATA - Demo Workshop
-- =====================================================

-- Insert demo workshop
INSERT INTO workshops (subdomain, name, logo_url, settings)
VALUES (
  'demo',
  'Xưởng Demo - Smart Cut Quote',
  'https://via.placeholder.com/200x80?text=DEMO',
  '{
    "company_info": {
      "name": "Xưởng Demo - Smart Cut Quote",
      "address": "123 Đường Demo, Quận 1, TP.HCM",
      "phone": "0901234567",
      "email": "demo@giaconglaser.vn",
      "website": "https://demo.giaconglaser.vn"
    },
    "materials": [
      {
        "id": "mat-001",
        "name": "Thép CT3",
        "grade": "CT3",
        "thickness": 3,
        "pricePerKg": 25000,
        "density": 7850,
        "cuttingSpeed": 1.5,
        "pierceCost": 500,
        "cutPricePerMeter": 1000
      },
      {
        "id": "mat-002",
        "name": "Inox 304",
        "grade": "304",
        "thickness": 2,
        "pricePerKg": 120000,
        "density": 8000,
        "cuttingSpeed": 1.2,
        "pierceCost": 800,
        "cutPricePerMeter": 1500
      },
      {
        "id": "mat-003",
        "name": "Thép CT3",
        "grade": "CT3",
        "thickness": 5,
        "pricePerKg": 25000,
        "density": 7850,
        "cuttingSpeed": 1.2,
        "pierceCost": 700,
        "cutPricePerMeter": 1200
      }
    ],
    "machines": [
      {
        "id": "mac-001",
        "name": "Laser Fiber 3000W",
        "hourlyRate": 500000,
        "maxThickness": 20
      }
    ],
    "operations": [
      {
        "id": "op-001",
        "name": "Uốn cạnh",
        "pricePerUnit": 5000
      },
      {
        "id": "op-002",
        "name": "Hàn",
        "pricePerUnit": 10000
      },
      {
        "id": "op-003",
        "name": "Mạ kẽm",
        "pricePerUnit": 15000
      }
    ],
    "pricing": {
      "web_markup_percentage": 20,
      "tax_rate": 10,
      "material_markup_percentage": 15,
      "default_shipping": 0
    },
    "referral": {
      "enabled": true,
      "discount_percentage": 5,
      "referee_discount_percentage": 3
    }
  }'::JSONB
)
ON CONFLICT (subdomain) DO NOTHING;
