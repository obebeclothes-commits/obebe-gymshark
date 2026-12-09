@echo off
cd /d "%~dp0"
echo === MARKETPLACE: SOLO PENDIENTES (1 ventana, rapido) ===
echo.
echo Omite lo que ya tiene [OK] en marketplace-pendientes\log-publicacion.txt
echo NO borra anuncios vivos. NO usa --republicar.
echo Script: scripts\publicar-marketplace-paralelo.py
echo.
if exist "marketplace-pendientes\.publicando.lock" del /f "marketplace-pendientes\.publicando.lock"
python -u scripts\publicar-marketplace-paralelo.py --ventanas 1 --rapido
echo.
pause