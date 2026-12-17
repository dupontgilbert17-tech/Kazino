'use strict';const db=require('../src/db');db.migrate().then(()=>{console.log(db.pool?'migrated':'no DATABASE_URL, memory fallback');process.exit(0);}).catch(e=>{console.error(e);process.exit(1);});
