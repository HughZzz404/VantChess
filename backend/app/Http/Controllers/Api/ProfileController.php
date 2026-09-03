<?php

namespace App\Http\Controllers\Api;

use App\Models\User;
use App\Support\HistoryEntryPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class ProfileController
{
    public function show(Request $request): JsonResponse
    {
        return response()->json(['profile' => $this->profile($request->user())]);
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'avatarId' => ['sometimes', 'string', 'in:knight-gold,rook-ivory,bishop-gold,queen-ivory'],
            'visibility' => ['sometimes', 'in:public,private'],
        ]);

        $user = $request->user();
        $user->fill(array_filter([
            'avatar_id' => $data['avatarId'] ?? null,
            'profile_visibility' => $data['visibility'] ?? null,
        ], static fn ($value) => $value !== null));
        $user->save();

        return response()->json(['profile' => $this->profile($user)]);
    }

    public function publicShow(Request $request, string $username): JsonResponse
    {
        $player = User::query()->where('username_key', Str::lower($username))->first();

        if (! $player) {
            return response()->json([
                'error' => 'profile_not_found',
                'message' => '找不到该用户',
            ], 404);
        }

        if ($player->profile_visibility === 'private' && (string) $request->user()->id !== (string) $player->id) {
            return response()->json([
                'error' => 'profile_private',
                'message' => '该用户的个人主页为私密状态',
            ], 403);
        }

        return response()->json([
            'profile' => $this->profile($player),
            'recentGames' => $player->histories()
                ->latest('played_at')
                ->limit(10)
                ->get()
                ->map(fn ($history) => HistoryEntryPresenter::forPublic($history))
                ->values(),
        ]);
    }

    private function profile(User $user): array
    {
        return [
            'username' => $user->username,
            'avatar' => ['id' => $user->avatar_id],
            'visibility' => $user->profile_visibility,
            'rating' => [
                'value' => $user->rating,
                'label' => $user->rated_games < 10 ? '临时等级分' : '稳定等级分',
            ],
            'record' => [
                'wins' => $user->wins,
                'losses' => $user->losses,
                'draws' => $user->draws,
                'games' => $user->rated_games,
            ],
        ];
    }
}
