import { useEffect } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { useNavigate } from 'react-router-dom';
import { android } from '../services/api';

export function useAndroidBackButton(pathname: string) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!android) return;
    const subscription = NativeApp.addListener(
      'backButton',
      ({ canGoBack }) => {
        if (canGoBack) navigate(-1);
        else if (pathname !== '/') navigate('/', { replace: true });
        else void NativeApp.exitApp();
      },
    );
    return () => {
      void subscription.then((listener) => listener.remove());
    };
  }, [pathname, navigate]);
}
