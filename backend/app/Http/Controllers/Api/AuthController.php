<?php

namespace App\Http\Controllers\Api;

use App\Models\Invitation;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;

class AuthController
{
    public function register(Request $request): JsonResponse
    {
        $data = $request->validate([
            'invitationCode' => ['required', 'string', 'max:128'],
            'username' => ['required', 'string', 'regex:/^[A-Za-z0-9_]{3,24}$/'],
            'password' => ['required', 'string', 'min:12', 'max:128'],
            'acceptTerms' => ['accepted'],
            'acceptFairPlay' => ['accepted'],
        ]);
        $usernameKey = Str::lower(trim($data['username']));
        try {
            $user = DB::transaction(function () use ($data, $usernameKey): User {
                $invitation = Invitation::where('code_hash', hash('sha256', trim($data['invitationCode'])))->lockForUpdate()->first();
                abort_unless($invitation && $invitation->used_by_user_id === null, 403, 'invalid_invitation');
                abort_if(User::where('username_key', $usernameKey)->exists(), 409, 'username_taken');
                $user = User::create(['username' => trim($data['username']), 'username_key' => $usernameKey, 'password' => $data['password'], 'avatar_id' => 'knight-gold', 'profile_visibility' => 'public', 'rating' => 1200, 'rated_games' => 0, 'wins' => 0, 'losses' => 0, 'draws' => 0]);
                $invitation->update(['used_at' => now(), 'used_by_user_id' => $user->id]);
                return $user;
            });
        } catch (HttpException $exception) {
            $codes = ['invalid_invitation' => '邀请码无效或已被使用', 'username_taken' => '用户名已被占用'];
            return response()->json(['error' => $exception->getMessage(), 'message' => $codes[$exception->getMessage()] ?? '注册失败'], $exception->getStatusCode());
        }
        return response()->json([
            'user' => $this->publicUser($user),
            'token' => $user->createToken('xchess-web')->plainTextToken,
        ], 201);
    }

    public function login(Request $request): JsonResponse
    {
        $data = $request->validate(['username' => ['required', 'string'], 'password' => ['required', 'string']]);
        $user = User::where('username_key', Str::lower(trim($data['username'])))->first();
        if (! $user || ! Hash::check($data['password'], $user->password)) {
            return response()->json(['error' => 'invalid_credentials', 'message' => '用户名或密码错误'], 401);
        }
        return response()->json(['user' => $this->publicUser($user), 'token' => $user->createToken('xchess-web')->plainTextToken]);
    }

    public function logout(Request $request): JsonResponse
    {
        $request->user()->currentAccessToken()?->delete();
        return response()->json(null, 204);
    }

    public function me(Request $request): JsonResponse { return response()->json(['user' => $this->publicUser($request->user())]); }

    private function publicUser(User $user): array { return ['id' => (string) $user->id, 'username' => $user->username, 'profile' => ['username' => $user->username, 'avatar' => ['id' => $user->avatar_id], 'visibility' => $user->profile_visibility, 'rating' => ['value' => $user->rating, 'label' => $user->rated_games < 10 ? '临时等级分' : '稳定等级分'], 'record' => ['wins' => $user->wins, 'losses' => $user->losses, 'draws' => $user->draws, 'games' => $user->rated_games]]]; }
}
