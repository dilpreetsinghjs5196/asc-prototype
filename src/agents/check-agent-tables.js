import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set in environment variables.');
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const tablesToCheck = ['agent_runs', 'agent_tasks', 'agent_events', 'agent_context', 'agent_approvals', 'agent_errors'];

async function verifyAgentTables() {
    console.log("Checking agent logging tables in Supabase database...\n");
    for (const table of tablesToCheck) {
        const { error } = await supabase
            .from(table)
            .select('*')
            .limit(1);

        if (error) {
            if (error.code === 'PGRST116' || error.message.includes('relation') || error.message.includes('does not exist')) {
                console.log(`❌ Table "${table}" does NOT exist.`);
            } else {
                console.log(`⚠️ Table "${table}" returned error:`, error.message);
            }
        } else {
            console.log(`✅ Table "${table}" exists.`);
        }
    }
}

verifyAgentTables();
