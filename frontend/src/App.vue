<template>
  <div class="xchess-app">
    <header class="site-header">
      <RouterLink class="brand" to="/">XCHESS</RouterLink>
      <nav aria-label="主导航"><RouterLink to="/profile">个人主页</RouterLink><RouterLink to="/matchmaking">自动匹配</RouterLink></nav>
    </header>
    <RouterView />
  </div>
</template>