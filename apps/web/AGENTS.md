# Interfaz web y Android

- Declara las rutas en `routes/AppRoutes.tsx`. Ubica las pantallas en `components/pages` y mantén junto a ellas los formularios y estilos propios. Usa `components/views` para bloques de interfaz compartidos y `components/core` para piezas básicas reutilizables.
- Coloca lógica React reutilizable en `hooks`, el estado de sesión en `store` y la conexión a la API en `services`. Usa componentes de función, estado local y efectos para sincronización con sistemas externos. Reserva Context para estado compartido como la sesión.
- Utiliza HTML semántico, formularios nativos, FormData y contratos Zod. Comprueba etiquetas, teclado, foco, contraste, estados de espera y lectores de pantalla.
- Usa CSS nativo. Deja tokens y base en `styles/global.css` y usa módulos junto a cada componente. Respeta las áreas seguras, los temas del sistema y la preferencia de movimiento reducido.
- Consume la API con `@photos/api-client`. Usa el proxy same-origin en web y el adaptador Keystore en Android. Trata las variables VITE como públicas.
- Valida rutas, formulario y sesión con `npm run test:web`. Para cambios nativos empieza en [docs/mobile.md](../../docs/mobile.md).
