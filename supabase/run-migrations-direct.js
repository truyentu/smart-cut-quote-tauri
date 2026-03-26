/**
 * Run Supabase Migrations - Direct API approach
 */

const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

// Read credentials
const envPath = path.join(__dirname, '../web/.env.local');
const envContent = fs.readFileSync(envPath, 'utf8');
const SUPABASE_URL = envContent.match(/NEXT_PUBLIC_SUPABASE_URL=(.+)/)[1].trim();
const SUPABASE_SERVICE_KEY = envContent.match(/SUPABASE_SERVICE_ROLE_KEY=(.+)/)[1].trim();

console.log('🔑 Credentials loaded');
console.log('📍 URL:', SUPABASE_URL);

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});

async function runMigrations() {
  console.log('\n🚀 Running Supabase Migrations...\n');

  try {
    // Read migrations
    const sqlPath = path.join(__dirname, 'combined_migrations.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    console.log('📄 Loaded migrations file');
    console.log(`📊 Size: ${(sql.length / 1024).toFixed(2)} KB\n`);

    // Split SQL into individual statements (simple approach)
    const statements = sql
      .split(/;\s*$/gm)
      .map(s => s.trim())
      .filter(s => s.length > 0 && !s.startsWith('--'));

    console.log(`📝 Found ${statements.length} SQL statements\n`);

    // Execute via Supabase's SQL endpoint (requires proper permissions)
    // Note: This uses internal APIs and might not work without database password

    console.log('⚠️  Direct SQL execution via API requires database password.');
    console.log('📋 Please run migrations manually:\n');
    console.log('Option 1: Supabase Dashboard');
    console.log('  1. Open: https://supabase.com/dashboard/project/' + SUPABASE_URL.split('.')[0].split('//')[1]);
    console.log('  2. Go to SQL Editor');
    console.log('  3. Copy/paste combined_migrations.sql');
    console.log('  4. Click RUN\n');

    console.log('Option 2: Use migrations.html helper');
    console.log('  Open:', path.join(__dirname, 'migrations.html'));
    console.log('  Click button to copy SQL\n');

    // Test database connection
    console.log('🔍 Testing database connection...\n');
    const { data, error } = await supabase.from('workshops').select('*').limit(1);

    if (error && error.code === '42P01') {
      console.log('❌ Tables do not exist yet - migrations needed');
      console.log('Error:', error.message);
    } else if (error) {
      console.log('⚠️  Database error:', error.message);
    } else {
      console.log('✅ Database connection successful!');
      if (data && data.length > 0) {
        console.log(`✅ Found ${data.length} workshop(s) - migrations already applied!`);
        console.log('\nWorkshops:');
        data.forEach(w => {
          console.log(`  - ${w.name} (${w.subdomain})`);
        });
      } else {
        console.log('⚠️  Tables exist but no data - need to run seed.sql');
      }
    }

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    process.exit(1);
  }
}

runMigrations();
