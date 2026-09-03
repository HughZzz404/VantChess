<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProfileController
{
    public function show(Request $request): JsonResponse { $user = $request->user(); return response()->json(['profile' => $this->profile($user)]); }
    public function update(Request $request): JsonResponse { $data = $request->validate(['avatarId' => ['sometimes', 'string', 'in:knight-gold,rook-ivory,bishop-gold,queen-ivory'], 'visibility' => ['sometimes', 'in:public,private']]); $user = $request->user(); $user->fill(array_filter(['avatar_id' => $data['avatarId'] ?? null, 'profile_visibility' => $data['visibility'] ?? null], static fn ($value) => $value !== null)); $user->save(); return response()->json(['profile' => $this->profile($user)]); }
    private function profile($user): array { return ['username' => $user->username, 'avatar' => ['id' => $user->avatar_id], 'visibility' => $user->profile_visibility, 'rating' => ['value' => $user->rating, 'label' => $user->rated_games < 10 ? '临时等级分' : '稳定等级分'], 'record' => ['wins' => $user->wins, 'losses' => $user->losses, 'draws' => $user->draws, 'games' => $user->rated_games]]; }
}