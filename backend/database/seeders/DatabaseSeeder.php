<?php

namespace Database\Seeders;

use App\Models\Invitation;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    public function run(): void
    {
        foreach (['XCHESS-DEMO-01', 'XCHESS-DEMO-02'] as $code) {
            Invitation::firstOrCreate(['code_hash' => hash('sha256', $code)]);
        }
    }
}
