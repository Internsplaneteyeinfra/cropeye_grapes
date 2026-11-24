
import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Satellite, Leaf, Phone, Lock, Eye, EyeOff } from 'lucide-react';

import {
  setAuthData,
  getAuthToken,
  clearAuthData,
} from '../utils/auth';

import { USE_MOCK_AUTH } from '../config/authConfig.js';
import { login } from '../api';
import { saveUserIndustryFromProfile } from '../utils/userIndustry';
import { resetFarmerProfileStore } from '../hooks/useFarmerProfile';

export type UserRole =
  | 'manager'
  | 'admin'
  | 'fieldofficer'
  | 'farmer'
  | 'owner';

interface LoginProps {
  onLoginSuccess: (role: UserRole, token: string) => void;
}

const roleMap: Record<number, UserRole> = {
  1: 'farmer',
  2: 'fieldofficer',
  3: 'manager',
  4: 'owner',
};

const normalizeRole = (role: any): UserRole | null => {
  if (role == null) return null;

  if (typeof role === 'object') {
    if (role.name) return normalizeRole(role.name);
    if (role.id != null) return roleMap[Number(role.id)] || null;
    return null;
  }

  if (typeof role === 'number') {
    return roleMap[role] || null;
  }

  const normalized = String(role)
    .toLowerCase()
    .replace(/[\s_-]/g, '');

  const aliases: Record<string, UserRole> = {
    farmer: 'farmer',
    fieldofficer: 'fieldofficer',
    fo: 'fieldofficer',
    manager: 'manager',
    owner: 'owner',
    admin: 'admin',
  };

  return aliases[normalized] || null;
};

// Validate JWT structure and expiration.
const isTokenInvalidOrExpired = (token: string): boolean => {
  try {
    const parts = token.split('.');

    if (parts.length !== 3) return true;

    const payload = parts[1]
      .replace(/-/g, '+')
      .replace(/_/g, '/');

    const decoded = atob(payload);

    const parsedPayload = JSON.parse(
      decodeURIComponent(
        Array.from(decoded)
          .map(char =>
            '%' + char.charCodeAt(0).toString(16).padStart(2, '0')
          )
          .join('')
      )
    );

    if (
      typeof parsedPayload.exp === 'number' &&
      parsedPayload.exp * 1000 <= Date.now()
    ) {
      return true;
    }

    return false;
  } catch {
    return true;
  }
};

const Login: React.FC<LoginProps> = ({ onLoginSuccess }) => {
  const [phone_number, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Clear invalid or expired authentication when login page loads.
  useEffect(() => {
    if (USE_MOCK_AUTH) return;

    if (window.location.pathname === '/login') {
      const token = getAuthToken();

      if (token && isTokenInvalidOrExpired(token)) {
        console.warn('Invalid or expired token. Clearing authentication.');
        clearAuthData();
      }
    }
  }, []);

  // Mock authentication.
  const completeMockLogin = async (
    phoneOrAlias: string,
    pass: string
  ) => {
    const { mockLogin, MOCK_ACCESS_TOKEN } = await import(
      '../mockAuth/mockAuthService.js'
    );

    const user = mockLogin(phoneOrAlias.trim(), pass);

    if (!user) {
      throw new Error(
        'Invalid login. Please check your phone number and password.'
      );
    }

    const userRole = normalizeRole(user.role);

    if (!userRole) {
      throw new Error('Invalid user role in mock login.');
    }

    const token = MOCK_ACCESS_TOKEN;

    // Remove any previous account session.
    clearAuthData();

    localStorage.setItem('authUser', JSON.stringify(user));

    setAuthData(token, userRole, {
      first_name: user.name || '',
      last_name: '',
      phone_number: user.phone_number,
      username: user.phone_number,
      id: user.id ?? 0,
    });

    resetFarmerProfileStore();

    onLoginSuccess(userRole, token);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (loading) return;

    setLoading(true);
    setError('');

    try {
      // Mock authentication.
      if (USE_MOCK_AUTH) {
        await completeMockLogin(phone_number, password);
        return;
      }

      // Real backend authentication.
      const response = await login(
        phone_number.trim(),
        password
      );

      const result = response.data;

      const token = result?.access || result?.token;
      const refreshToken = result?.refresh || null;
      const userData = result?.user;

      if (!token) {
        throw new Error('No authentication token received.');
      }

      if (!userData) {
        throw new Error('User information missing from login response.');
      }

      // Determine role from backend response.
      const userRole =
        normalizeRole(userData.role) ||
        normalizeRole(userData.role_id);

      if (!userRole) {
        console.error('Invalid backend user role:', userData);
        throw new Error('Invalid user role received from server.');
      }

      // Prepare authenticated user information.
      const userDataToStore = {
        first_name: userData.first_name || '',
        last_name: userData.last_name || '',
        phone_number: userData.phone_number || phone_number.trim(),
        username: userData.username || phone_number.trim(),
        id: userData.id ?? '',
        industry: userData.industry ?? null,
        industry_id:
          userData.industry_id ??
          userData.industry?.id ??
          null,
      };

      // Clear the previous account session and stale refresh token.
      clearAuthData();

      // Store new authentication information.
      setAuthData(
        token,
        userRole,
        userDataToStore,
        refreshToken
      );

      // Save industry information from authenticated profile.
      saveUserIndustryFromProfile(userData);

      // Reset previous farmer-specific cached information.
      resetFarmerProfileStore();

      console.log('Login successful:', {
        role: userRole,
        userId: userData.id,
        industry: userData.industry,
      });

      // Navigate to the appropriate dashboard.
      onLoginSuccess(userRole, token);

    } catch (err: any) {
      console.error('Login error:', err);

      if (err.response) {
        const status = err.response.status;
        const data = err.response.data;

        if (status === 400) {
          setError(
            data?.detail ||
            data?.message ||
            'Invalid phone number or password.'
          );
        } else if (status === 401) {
          setError(
            data?.detail ||
            data?.message ||
            'Authentication failed. Check your credentials.'
          );
        } else if (status === 403) {
          setError(
            data?.detail ||
            data?.message ||
            'Access denied. Please contact your administrator.'
          );
        } else if (status >= 500) {
          setError('Server error. Please try again later.');
        } else {
          setError(
            data?.detail ||
            data?.message ||
            `Login failed (${status}).`
          );
        }
      } else if (err.request) {
        setError(
          'Cannot reach the login API. Please check your internet connection and backend server.'
        );
      } else {
        setError(err.message || 'Login failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-100 relative overflow-hidden">

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.4 }}
        style={{
          backgroundImage: `url('/icons/sugarcane main slide.jpg')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
        className="absolute inset-0"
      />

      <div className="absolute top-0 left-0 w-full flex justify-center items-center p-2 md:p-4 z-20">
        <img
          src="/icons/cropw.png"
          alt="SmartCropLogo"
          className="w-56 h-48 md:w-72 md:h-60 object-contain max-w-[60vw] md:max-w-[288px]"
          style={{ maxWidth: '60vw', height: 'auto' }}
        />
      </div>

      <div className="relative min-h-screen flex flex-col md:flex-row items-center justify-center p-1 sm:p-2 md:p-4 overflow-hidden pt-25">

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/80 backdrop-blur-sm rounded-2xl shadow-xl w-full max-w-5xl flex flex-col md:flex-row overflow-hidden"
        >

          {/* Left Panel */}
          <motion.div
            initial={{ x: -50, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            className="w-full md:w-1/2 bg-emerald-600 p-6 md:p-12 flex flex-col justify-center items-center text-white relative overflow-hidden"
          >
            <div className="absolute inset-0 bg-[url('/icons/sugarcane-plant.jpg')] bg-cover bg-center opacity-10" />

            <div className="relative z-10">
              <div className="flex items-center justify-center mb-8">
                <h1 className="text-4xl font-bold tracking-wide">
                  CROPEYE
                </h1>
              </div>

              <p className="text-lg text-emerald-50 mb-6 text-center">
                Welcome to the future of agriculture
              </p>

              <div className="flex items-center justify-center space-x-2">
                <Leaf className="w-5 h-5" />
                <span>Intelligent Farming Solutions</span>
              </div>
            </div>
          </motion.div>

          {/* Right Panel */}
          <div className="w-full md:w-1/2 p-6 md:p-12">

            <motion.div
              initial={{ opacity: 0, x: 50 }}
              animate={{ opacity: 1, x: 0 }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >

              <h3 className="text-3xl font-bold text-gray-800 mb-6 text-center">
                Login
              </h3>

              {/* Error Display */}
              {error && (
                <div
                  role="alert"
                  className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4 w-full max-w-sm text-sm"
                >
                  {error}
                </div>
              )}

              {/* Login Form */}
              <form
                onSubmit={handleLogin}
                className="space-y-6 w-full max-w-sm"
              >

                {/* Phone Number */}
                <div className="relative">
                  <div className="flex items-center border border-gray-300 rounded-lg px-3 py-3 bg-white focus-within:ring-2 focus-within:ring-emerald-500 focus-within:border-emerald-500">

                    <Phone className="w-5 h-5 mr-3 text-gray-500" />

                    <input
                      type="tel"
                      placeholder="Enter phone number"
                      value={phone_number}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="w-full outline-none text-gray-700"
                      required
                      disabled={loading}
                      autoComplete="username"
                    />

                  </div>
                </div>

                {/* Password */}
                <div className="relative">
                  <div className="flex items-center border border-gray-300 rounded-lg px-3 py-3 bg-white focus-within:ring-2 focus-within:ring-emerald-500 focus-within:border-emerald-500">

                    <Lock className="w-5 h-5 mr-3 text-gray-500" />

                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full outline-none text-gray-700 pr-10"
                      required
                      disabled={loading}
                      autoComplete="current-password"
                    />

                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="ml-2 p-1 text-gray-500 hover:text-gray-700 focus:outline-none transition-colors"
                      disabled={loading}
                      aria-label={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="w-5 h-5" />
                      ) : (
                        <Eye className="w-5 h-5" />
                      )}
                    </button>

                  </div>
                </div>

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={
                    loading ||
                    !phone_number.trim() ||
                    !password
                  }
                  className="w-full bg-emerald-600 text-white py-3 px-4 rounded-lg font-semibold hover:bg-emerald-700 focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {loading ? (
                    <div className="flex items-center justify-center">
                      <Satellite className="w-5 h-5 animate-spin mr-2" />
                      Submitting...
                    </div>
                  ) : (
                    'Submit'
                  )}
                </button>

              </form>
            </motion.div>
          </div>

        </motion.div>
      </div>
    </div>
  );
};

export default Login;
