require("dotenv").config();
const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function main() {
  const { error } = await supabase.from("class_infos").upsert(
    {
      cle: "examen",
      contenu: "Bot connecte le 30/05/2026 - teste avec !info examen",
      created_by: "24176283818",
      updated_by: "24176283818",
    },
    { onConflict: "cle" }
  );

  if (error) {
    console.error(error.message);
    process.exit(1);
  }

  console.log('Entree test "examen" creee.');
}

main();
