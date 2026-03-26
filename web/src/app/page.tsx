import Link from 'next/link';

export default function Home() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8">
      <main className="max-w-4xl mx-auto text-center">
        <h1 className="text-5xl font-bold mb-6 bg-gradient-to-r from-blue-600 to-cyan-600 bg-clip-text text-transparent">
          Smart Cut Quote O2O
        </h1>

        <p className="text-xl text-gray-600 mb-8">
          Hệ thống báo giá cắt laser tự động - Nhanh chóng, chính xác, tiện lợi
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          <div className="p-6 bg-white rounded-lg shadow-md border border-gray-200">
            <div className="text-4xl mb-3">📤</div>
            <h3 className="font-semibold mb-2">Upload DXF</h3>
            <p className="text-sm text-gray-600">
              Kéo thả file CAD của bạn
            </p>
          </div>

          <div className="p-6 bg-white rounded-lg shadow-md border border-gray-200">
            <div className="text-4xl mb-3">⚡</div>
            <h3 className="font-semibold mb-2">Tính Toán Tức Thì</h3>
            <p className="text-sm text-gray-600">
              WASM nesting engine mạnh mẽ
            </p>
          </div>

          <div className="p-6 bg-white rounded-lg shadow-md border border-gray-200">
            <div className="text-4xl mb-3">💰</div>
            <h3 className="font-semibold mb-2">Nhận Báo Giá</h3>
            <p className="text-sm text-gray-600">
              Giá chính xác ngay lập tức
            </p>
          </div>
        </div>

        <Link href="/quote">
          <button className="px-8 py-4 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 transition-colors text-lg">
            Bắt Đầu Báo Giá
          </button>
        </Link>

        <div className="mt-12 p-6 bg-gradient-to-r from-green-50 to-blue-50 rounded-lg border border-green-200">
          <h3 className="font-semibold mb-2 text-green-800">🚀 Setup Guide</h3>
          <p className="text-sm text-gray-700 mb-3">
            Để chạy được app, bạn cần setup:
          </p>
          <ol className="text-left text-sm text-gray-700 space-y-2 max-w-2xl mx-auto">
            <li>1. Tạo Supabase project và chạy migrations trong folder <code className="bg-gray-200 px-2 py-1 rounded">/supabase/migrations/</code></li>
            <li>2. Copy <code className="bg-gray-200 px-2 py-1 rounded">.env.example</code> thành <code className="bg-gray-200 px-2 py-1 rounded">.env.local</code> và điền API keys</li>
            <li>3. Chạy <code className="bg-gray-200 px-2 py-1 rounded">npm install</code></li>
            <li>4. Chạy <code className="bg-gray-200 px-2 py-1 rounded">npm run dev</code></li>
          </ol>
        </div>

        <div className="mt-8 text-sm text-gray-500">
          <p>📚 Xem chi tiết kế hoạch tại <code className="bg-gray-200 px-2 py-1 rounded">/o2o-project-plan/</code></p>
        </div>
      </main>
    </div>
  );
}
