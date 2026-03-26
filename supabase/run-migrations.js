/**
 * Run Supabase Migrations
 * This script executes SQL migrations on the Supabase database
 */

const fs = require('fs');
const path = require('path');

// Read credentials from .env.local
const envPath = path.join(__dirname, '../web/.env.local');
const envContent = fs.readFileSync(envPath, 'utf8');
const SUPABASE_URL = envContent.match(/NEXT_PUBLIC_SUPABASE_URL=(.+)/)[1].trim();
const SUPABASE_SERVICE_KEY = envContent.match(/SUPABASE_SERVICE_ROLE_KEY=(.+)/)[1].trim();

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('❌ Missing Supabase credentials in .env.local');
  process.exit(1);
}

async function runSQL(sql) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/exec_sql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_SERVICE_KEY,
      'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
    },
    body: JSON.stringify({ query: sql }),
  });

  if (!response.ok) {
    // Try alternative method - direct query
    const pgRestUrl = `${SUPABASE_URL}/rest/v1/`;
    console.log('Trying alternative method...');
  }

  return response;
}

async function runMigrations() {
  console.log('🚀 Running Supabase Migrations...\n');

  try {
    // Read combined migrations file
    const sqlPath = path.join(__dirname, 'combined_migrations.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    console.log('📄 Loaded migrations file');
    console.log(`📊 Size: ${(sql.length / 1024).toFixed(2)} KB\n`);

    // Note: Supabase doesn't have a direct REST API for running arbitrary SQL
    // You need to run this via the Supabase SQL Editor or CLI
    console.log('⚠️  Manual steps required:');
    console.log('1. Go to https://supabase.com/dashboard');
    console.log('2. Select your project');
    console.log('3. Go to SQL Editor');
    console.log('4. Copy and paste the contents of:');
    console.log(`   ${sqlPath}`);
    console.log('5. Click "Run" to execute\n');

    console.log('✅ Or use Supabase CLI:');
    console.log('   npx supabase db push --db-url YOUR_DATABASE_URL\n');

    // Create a simplified HTML file for easy copy-paste
    const htmlPath = path.join(__dirname, 'migrations.html');
    const html = `<!DOCTYPE html>
<html>
<head>
  <title>Supabase Migrations</title>
  <style>
    body { font-family: monospace; padding: 20px; }
    pre { background: #f5f5f5; padding: 20px; overflow: auto; }
    button { padding: 10px 20px; font-size: 16px; cursor: pointer; }
  </style>
</head>
<body>
  <h1>Supabase Migrations</h1>
  <button onclick="copyToClipboard()">📋 Copy SQL to Clipboard</button>
  <pre id="sql">${sql.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>
  <script>
    function copyToClipboard() {
      const sql = document.getElementById('sql').textContent;
      navigator.clipboard.writeText(sql).then(() => {
        alert('✅ Copied to clipboard! Now paste in Supabase SQL Editor.');
      });
    }
  </script>
</body>
</html>`;

    fs.writeFileSync(htmlPath, html);
    console.log(`📝 Created helper file: ${htmlPath}`);
    console.log('   Open this file in browser to copy SQL easily.\n');

  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

runMigrations();
