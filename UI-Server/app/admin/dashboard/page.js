'use client';

import React, { useState } from 'react';
import { 
  LayoutDashboard, 
  FolderOpen, 
  Activity, 
  ShieldAlert, 
  Settings, 
  Bell, 
  Search,
  Zap,
  ChevronRight,
  User,
  ExternalLink,
  Cpu,
  Globe,
  Database,
  Server,
  Map as MapIcon,
  BarChart3,
  ShieldCheck,
  Plus,
  Download,
  Filter,
  MoreVertical,
  RotateCcw,
  UserPlus,
  ArrowUpRight,
  ArrowDownRight,
  MessageSquare,
  CreditCard,
  LogOut,
  ChevronDown,
  Clock
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

/* ------------------------------------------------------------------
   Shared Components
------------------------------------------------------------------ */

const SidebarItem = ({ icon: Icon, label, isActive, onClick, hasBadge }) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl transition-all duration-300 group ${
      isActive 
        ? 'bg-blue-600 text-white shadow-[0_0_15px_rgba(37,99,235,0.4)]' 
        : 'text-gray-500 hover:bg-white/5 hover:text-white'
    }`}
  >
    <div className={`transition-all duration-300 ${
      isActive ? 'text-white' : 'text-gray-500 group-hover:text-white'
    }`}>
      <Icon size={16} />
    </div>
    <span className={`text-[11px] tracking-wide transition-colors ${
      isActive ? 'font-bold' : 'font-semibold'
    }`}>{label}</span>
    {hasBadge && !isActive && (
      <span className="ml-auto w-1.5 h-1.5 rounded-full bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.6)]" />
    )}
  </button>
);

const StatCard = ({ title, value, subtitle, icon: Icon, trend, trendValue, color = "blue" }) => {
  const colors = {
    blue: {
      text: 'text-blue-400',
      bg: 'bg-blue-600',
      border: 'hover:border-blue-500/30',
      glow: 'bg-blue-500/5 group-hover:bg-blue-500/10'
    },
    green: {
      text: 'text-green-400',
      bg: 'bg-green-600',
      border: 'hover:border-green-500/30',
      glow: 'bg-green-500/5 group-hover:bg-green-500/10'
    },
    cyan: {
      text: 'text-cyan-400',
      bg: 'bg-cyan-600',
      border: 'hover:border-cyan-500/30',
      glow: 'bg-cyan-500/5 group-hover:bg-cyan-500/10'
    },
    blue_light: {
      text: 'text-blue-300',
      bg: 'bg-blue-500',
      border: 'hover:border-blue-400/30',
      glow: 'bg-blue-400/5 group-hover:bg-blue-400/10'
    }
  };

  const theme = colors[color] || colors.blue;

  return (
    <div className={`bg-[#1a1625] border border-white/5 rounded-2xl p-6 relative overflow-hidden group ${theme.border} transition-all duration-300`}>
      <div className="flex justify-between items-start mb-4">
        <div className={`p-2 ${theme.text} rounded-lg transition-all duration-300 bg-white/5 group-hover:${theme.bg} group-hover:text-white`}>
          <Icon size={18} />
        </div>
        {trend && (
          <div className={`flex items-center space-x-1 px-2 py-0.5 rounded-md bg-${trend === 'up' ? 'green' : 'red'}-500/10 text-[9px] font-bold ${trend === 'up' ? 'text-green-400' : 'text-red-400'}`}>
            {trend === 'up' ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
            <span>{trendValue}</span>
          </div>
        )}
      </div>
      <div>
        <h3 className="text-2xl font-bold tracking-tight text-white mb-0.5">{value}</h3>
        <p className="text-gray-500 text-[10px] uppercase font-bold tracking-wider">{title}</p>
        {subtitle && <p className="text-[9px] text-gray-600 mt-2 font-medium">{subtitle}</p>}
      </div>
      <div className={`absolute -right-4 -bottom-4 w-24 h-24 rounded-full blur-2xl transition-all duration-500 ${theme.glow}`} />
    </div>
  );
};

/* ------------------------------------------------------------------
   0. Overview View (New)
------------------------------------------------------------------ */

const OverviewView = () => (
  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
    <div className="flex justify-between items-end">
      <div>
        <h1 className="mb-2 text-2xl font-bold tracking-tight text-white">System Health</h1>
        <p className="text-sm font-medium text-gray-500">Real-time metrics and performance overview.</p>
      </div>
      <div className="flex items-center space-x-3">
        <button className="bg-[#1a1625] border border-white/5 text-gray-400 px-4 py-2 rounded-xl text-xs font-bold hover:text-white transition-all flex items-center space-x-2">
          <Clock size={14} />
          <span>Last 24 Hours</span>
        </button>
        <button className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 shadow-[0_0_20px_rgba(37,99,235,0.3)]">
          <RotateCcw size={14} />
          <span>Refresh</span>
        </button>
      </div>
    </div>

    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      <StatCard title="Active Users" value="1,240" icon={User} trend="up" trendValue="+ 5%" />
      <StatCard title="Request Rate" value="450 req/s" icon={Zap} trend="up" trendValue="+ 12%" />
      <StatCard title="System Status" value="Operational" icon={ShieldCheck} trend="up" trendValue="Stable" color="green" />
    </div>

    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2 bg-[#1a1625] border border-white/5 rounded-2xl p-6">
        <div className="flex justify-between items-center mb-10">
          <h3 className="text-lg font-bold tracking-tight text-white">Server Uptime</h3>
          <div className="flex items-center space-x-2">
            <div className="w-2 h-2 rounded-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]" />
            <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Cluster A</span>
          </div>
        </div>
        <div className="relative h-64">
          <svg className="w-full h-full" viewBox="0 0 1000 200" preserveAspectRatio="none">
            <defs>
              <linearGradient id="blueGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2563eb" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path 
              d="M0,160 C100,150 150,130 200,140 C300,155 400,100 500,120 C600,140 700,90 800,100 C900,110 1000,60 1000,60 L1000,200 L0,200 Z" 
              fill="url(#blueGradient)" 
            />
            <motion.path 
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 2, ease: "easeOut" }}
              d="M0,160 C100,150 150,130 200,140 C300,155 400,100 500,120 C600,140 700,90 800,100 C900,110 1000,60 1000,60" 
              fill="none" 
              stroke="#2563eb" 
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
          <div className="absolute inset-x-0 bottom-0 flex justify-between text-[10px] text-gray-600 font-bold uppercase pt-4 border-t border-white/5">
            <span>00:00</span>
            <span>04:00</span>
            <span>08:00</span>
            <span>12:00</span>
            <span>16:00</span>
            <span>20:00</span>
            <span>Now</span>
          </div>
        </div>
      </div>

      <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6">
        <h3 className="mb-8 text-lg font-bold tracking-tight text-white">Resource Usage</h3>
        <div className="space-y-8">
          {[
            { label: 'CPU Load', val: 78, color: 'blue' },
            { label: 'Memory', val: 42, color: 'cyan' },
            { label: 'Storage', val: 24, color: 'blue' }
          ].map((item) => (
            <div key={item.label}>
              <div className="flex justify-between mb-3 text-xs font-bold">
                <span className="tracking-wider text-gray-400 uppercase">{item.label}</span>
                <span className="text-white">{item.val}%</span>
              </div>
              <div className="overflow-hidden w-full h-2 rounded-full bg-white/5">
                <motion.div 
                  initial={{ width: 0 }}
                  animate={{ width: `${item.val}%` }}
                  transition={{ duration: 1, delay: 0.5 }}
                  className={`h-full rounded-full bg-${item.color === 'blue' ? 'blue-500' : 'cyan-500'} shadow-[0_0_10px_rgba(${item.color === 'blue' ? '59,130,246' : '6,182,212'},0.4)]`}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>

    <div className="bg-[#1a1625] border border-white/5 rounded-2xl overflow-hidden">
      <div className="flex justify-between items-center p-6 border-b border-white/5">
        <h3 className="text-lg font-bold text-white">Project Members</h3>
        <button className="text-xs font-bold text-blue-400 hover:underline underline-offset-4">View All</button>
      </div>
      <table className="w-full text-xs text-left">
        <thead className="bg-white/[0.02] text-gray-500 uppercase tracking-widest text-[10px] font-bold">
          <tr>
            <th className="px-8 py-5">Member</th>
            <th className="px-8 py-5">Role</th>
            <th className="px-8 py-5">Status</th>
            <th className="px-8 py-5">Activity</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {[
            { name: 'Alice Smith', email: 'alice.s@project.pro', role: 'Admin', status: 'Online', activity: '2 mins ago', img: '1' },
            { name: 'John Carter', email: 'j.carter@dev.io', role: 'Editor', status: 'Offline', activity: '1 hour ago', img: '5' },
            { name: 'Elena Rossi', email: 'elena@design.co', role: 'Viewer', status: 'Online', activity: 'Active now', img: '8' }
          ].map(member => (
            <tr key={member.email} className="hover:bg-white/[0.01] transition-colors group">
              <td className="px-8 py-5">
                <div className="flex items-center space-x-4">
                  <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${member.img}`} alt={member.name} className="w-10 h-10 rounded-full border bg-white/5 border-white/10" />
                  <div>
                    <p className="text-sm font-bold text-white">{member.name}</p>
                    <p className="text-gray-500 text-[11px]">{member.email}</p>
                  </div>
                </div>
              </td>
              <td className="px-8 py-5">
                <span className="px-3 py-1 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[10px] font-bold uppercase tracking-wider">{member.role}</span>
              </td>
              <td className="px-8 py-5">
                <div className="flex items-center space-x-2">
                  <div className={`w-1.5 h-1.5 rounded-full ${member.status === 'Online' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' : 'bg-gray-600'}`} />
                  <span className={`font-bold text-[11px] ${member.status === 'Online' ? 'text-white' : 'text-gray-500'}`}>{member.status}</span>
                </div>
              </td>
              <td className="px-8 py-5 font-medium text-gray-400">{member.activity}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </motion.div>
);

/* ------------------------------------------------------------------
   1. Anomalies View (Original)
------------------------------------------------------------------ */

const AlertCard = ({ title, id, status, confidence, color }) => (
  <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-5 hover:border-white/10 transition-all group">
    <div className="flex justify-between items-start mb-4">
      <div className="flex items-center space-x-3">
        <div className={`p-2 rounded-lg bg-${color}-500/10 text-${color}-400`}>
          <ShieldAlert size={18} />
        </div>
        <div>
          <h4 className="text-sm font-medium text-white">{title}</h4>
          <p className="text-xs text-gray-500">IP: {id}</p>
        </div>
      </div>
      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-${color}-500/10 text-${color}-400 border border-${color}-500/20`}>
        {status}
      </span>
    </div>
    
    <div className="space-y-3">
      <div className="flex justify-between text-[10px] text-gray-400 mb-1">
        <span>AI Confidence Score</span>
        <span className="font-medium text-white">{confidence}%</span>
      </div>
      <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
        <motion.div 
          initial={{ width: 0 }}
          animate={{ width: `${confidence}%` }}
          className={`h-full bg-gradient-to-r ${color === 'cyan' ? 'from-cyan-500 to-blue-500' : color === 'orange' ? 'from-orange-500 to-yellow-500' : 'from-blue-500 to-cyan-500'}`}
        />
      </div>
      
      <div className="flex pt-2 space-x-2">
        <button className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${
          color === 'cyan' 
            ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-[0_0_15px_rgba(6,182,212,0.3)]' 
            : 'bg-white/5 hover:bg-white/10 text-gray-300'
        }`}>
          {color === 'cyan' ? 'Mitigate' : 'Investigate'}
        </button>
        <button className="px-4 py-2 text-xs text-gray-400 rounded-lg transition-all bg-white/5 hover:bg-white/10">
          Details
        </button>
      </div>
    </div>
  </div>
);

const AnomaliesView = () => (
  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-10">
    <section>
      <div className="bg-[#1a1625] border border-white/5 rounded-[2rem] p-8 relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-1/3 h-full bg-gradient-to-l to-transparent from-blue-600/10" />
        <div className="flex relative z-10 justify-between items-center">
          <div className="max-w-xl">
            <div className="flex items-center mb-6 space-x-2 text-blue-400">
              <Activity size={16} />
              <span className="text-xs font-bold uppercase tracking-[0.2em]">AI Insights Active</span>
            </div>
            <h1 className="mb-4 text-4xl font-bold tracking-tight text-white">Real-time Neural Analysis</h1>
            <p className="mb-8 text-lg leading-relaxed text-gray-400">
              Scanning 142 nodes for irregularities. The AI model has detected <span className="font-semibold text-cyan-500 underline decoration-cyan-500/30 underline-offset-4">2 critical anomalies</span> in the last hour.
            </p>
            <div className="flex items-center space-x-8">
              <div>
                <p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">Latency</p>
                <p className="font-bold text-white">24ms</p>
              </div>
              <div className="w-px h-8 bg-white/10" />
              <div>
                <p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">Traffic</p>
                <p className="font-bold text-white">1.2 GB/s</p>
              </div>
            </div>
          </div>
          <div className="hidden lg:block">
            <div className="relative w-64 h-40">
              <div className="absolute inset-0 rounded-full blur-3xl animate-pulse bg-blue-500/20" />
              <div className="flex relative flex-col justify-center items-center p-4 w-full h-full rounded-2xl border bg-black/40 border-white/10">
                <div className="flex relative justify-center items-center mb-4 w-12 h-12 rounded-full border-2 border-blue-500/30">
                  <div className="absolute w-8 h-8 rounded-full animate-ping bg-blue-500/20" />
                  <Activity className="text-blue-500" size={24} />
                </div>
                <p className="text-[10px] font-bold text-blue-400 uppercase tracking-[0.3em] animate-pulse">Scanning...</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section>
      <div className="flex justify-between items-end mb-6">
        <h2 className="text-xl font-bold text-white">Active Alerts</h2>
        <button className="flex items-center space-x-1 text-xs font-bold text-blue-400 transition-colors hover:text-blue-300">
          <span>View All Logs</span>
          <ExternalLink size={12} />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        <AlertCard title="Unusual Traffic Spike" id="192.168.0.1" status="Critical" confidence={98} color="cyan" />
        <AlertCard title="High CPU Latency" id="us-east-2" status="Warning" confidence={74} color="orange" />
        <AlertCard title="API Rate Limit" id="auth-v2" status="Info" confidence={45} color="blue" />
      </div>
    </section>

    <section className="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6">
        <div className="flex justify-between items-center mb-8">
          <div>
            <h3 className="text-lg font-bold text-white">Anomaly History</h3>
            <p className="text-xs text-gray-500">Last 24 Hours • 15 Events Detected</p>
          </div>
        </div>
        <div className="flex items-end px-2 space-x-2 h-48">
          {[40, 65, 35, 80, 55, 95, 45, 70, 40, 60, 85, 50].map((h, i) => (
            <div key={i} className="relative flex-1 group">
              <motion.div initial={{ height: 0 }} animate={{ height: `${h}%` }} className={`w-full rounded-t-sm transition-all duration-300 ${h > 80 ? 'bg-cyan-500 shadow-[0_0_15px_rgba(6,182,212,0.3)]' : 'bg-blue-500/40 group-hover:bg-blue-500/60'}`} />
            </div>
          ))}
        </div>
      </div>
      <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6">
        <h3 className="mb-6 text-lg font-bold text-white">Recent AI Analysis</h3>
        <div className="space-y-6">
          {[
            { title: 'Anomaly Mitigated', desc: 'Automated block rule applied to subnet 10.0.0.1/24', time: '14 mins ago', status: 'success' },
            { title: 'Model Retrained', desc: 'Weekly baseline update completed successfully.', time: '2 hours ago', status: 'info' },
            { title: 'New Node Scan', desc: 'Infrastructure expansion detected 12 new nodes.', time: '5 hours ago', status: 'warning' }
          ].map((item, i) => (
            <div key={i} className="flex items-start space-x-4 cursor-default group">
              <div className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${item.status === 'success' ? 'bg-green-500' : item.status === 'info' ? 'bg-blue-500' : 'bg-orange-500'}`} />
              <div>
                <h4 className="text-sm font-bold text-white transition-colors group-hover:text-blue-400">{item.title}</h4>
                <p className="mt-1 text-xs text-gray-500">{item.desc}</p>
                <p className="text-[10px] text-gray-600 mt-2 font-medium">{item.time}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  </motion.div>
);

/* ------------------------------------------------------------------
   2. Infrastructure View
------------------------------------------------------------------ */

const InfrastructureView = () => (
  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
    <div className="flex justify-between items-center">
      <div>
        <h1 className="mb-1 text-2xl font-bold tracking-tight text-white">Overview - US East</h1>
        <p className="text-xs font-medium text-gray-500">Status of US-East-1 region clusters.</p>
      </div>
      <div className="flex space-x-3">
        <button className="bg-[#1a1625] border border-white/5 hover:bg-white/10 text-white px-4 py-2 rounded-xl text-[10px] font-bold transition-all flex items-center space-x-2">
          <Download size={12} />
          <span>Export Report</span>
        </button>
        <button className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-[10px] font-bold transition-all flex items-center space-x-2 shadow-[0_0_15px_rgba(37,99,235,0.3)]">
          <Plus size={12} />
          <span>Add Server</span>
        </button>
      </div>
    </div>

    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
      <StatCard title="Avg Latency" value="24 ms" icon={Activity} trend="up" trendValue="New Improvement" />
      <StatCard title="Current Throughput" value="1.2 GB/s" icon={Globe} trend="up" trendValue="Peak Load" />
      <StatCard title="Error Rate" value="0.01%" icon={ShieldAlert} trend="down" trendValue="Stable" />
      <StatCard title="Active Nodes" value="142" icon={Server} trend="up" trendValue="+12" />
    </div>

    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      {/* Left Column: Two Charts */}
      <div className="space-y-6 lg:col-span-2">
        {/* Bandwidth Chart */}
        <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6 relative overflow-hidden group hover:border-white/10 transition-all duration-300">
        <div className="flex justify-between items-center mb-10">
          <div>
            <h3 className="mb-1 text-lg font-bold tracking-tight text-white">Bandwidth (In/Out)</h3>
            <p className="text-[10px] text-gray-500 font-medium flex items-center">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 mr-2 animate-pulse" />
              Real-time analysis • Live
            </p>
          </div>
          <div className="flex items-center space-x-6">
            <div className="flex items-center space-x-2">
              <div className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">Inbound</span>
            </div>
            <div className="flex items-center space-x-2">
              <div className="w-1.5 h-1.5 rounded-full bg-cyan-500" />
              <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">Outbound</span>
            </div>
          </div>
        </div>

          <div className="h-[220px] w-full relative">
            <svg className="overflow-visible w-full h-full" viewBox="0 0 1000 200" preserveAspectRatio="none">
              {/* Grid Lines */}
              {[0, 50, 100, 150, 200].map((y) => (
                <line key={y} x1="0" y1={y} x2="1000" y2={y} stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
              ))}
              
              {/* Peak Marker - Perfectly aligned to peak */}
              <motion.g 
                initial={{ opacity: 0, x: 10 }} 
                animate={{ opacity: 1, x: 0 }} 
                transition={{ delay: 2 }}
              >
                <circle cx="700" cy="10" r="4" fill="#2563eb" />
                <circle cx="700" cy="10" r="8" stroke="#2563eb" strokeWidth="1" fill="none" className="animate-ping" />
                <text x="715" y="15" fill="#2563eb" fontSize="11" fontWeight="bold" className="drop-shadow-[0_0_8px_rgba(37,99,235,0.5)]">1.2 GB/s Peak</text>
              </motion.g>

              <defs>
                <linearGradient id="infra-blue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.15" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
                </linearGradient>
              </defs>
              <motion.path
                d="M0,180 C100,60 150,190 200,80 C300,10 400,180 500,40 C600,180 700,10 800,160 C900,80 1000,180"
                fill="url(#infra-blue)"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 1 }}
              />
              <motion.path
                d="M0,180 C100,60 150,190 200,80 C300,10 400,180 500,40 C600,180 700,10 800,160 C900,80 1000,180"
                fill="none"
                stroke="#2563eb"
                strokeWidth="2.5"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 2, ease: "easeInOut" }}
              />

              <motion.path
                d="M0,190 C150,140 250,195 400,150 C550,190 650,120 800,185 C900,160 1000,190"
                fill="none"
                stroke="#06b6d4"
                strokeWidth="2"
                strokeDasharray="6 4"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 2.5, ease: "easeInOut", delay: 0.2 }}
              />
            </svg>

            <div className="absolute -bottom-8 left-0 right-0 flex justify-between text-[9px] font-bold text-gray-600 uppercase tracking-tighter">
              <span>10:00 AM</span>
              <span>10:30 AM</span>
              <span>11:00 AM</span>
            </div>
          </div>
        </div>

        {/* Usage Distribution Chart */}
        <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6 relative overflow-hidden group hover:border-white/10 transition-all duration-300">
          <div className="flex justify-between items-center mb-8">
          <div>
            <h3 className="mb-1 text-lg font-bold tracking-tight text-white">Usage Distribution</h3>
            <p className="text-[10px] text-gray-500 font-medium">Resource allocation per node</p>
          </div>
          <div className="flex items-center space-x-3">
            <div className="px-2 py-1 rounded bg-white/5 text-[9px] text-gray-500 font-bold uppercase border border-white/5">v2.4</div>
            <button className="text-gray-500 transition-colors hover:text-white">
              <MoreVertical size={16} />
            </button>
          </div>
        </div>
          
          <div className="h-[140px] w-full relative">
            <svg className="overflow-visible w-full h-full" viewBox="0 0 1000 100" preserveAspectRatio="none">
              <line x1="0" y1="100" x2="1000" y2="100" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
              <motion.path
                d="M0,80 C150,85 250,95 350,50 C450,10 550,80 650,90 C750,95 850,50 1000,85"
                fill="none"
                stroke="#2563eb"
                strokeWidth="2"
                strokeDasharray="6 4"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 2, delay: 0.5 }}
              />
              <motion.path
                d="M0,90 C150,92 250,88 350,95 C450,98 550,95 650,85 C750,50 850,20 1000,80"
                fill="none"
                stroke="#0891b2"
                strokeWidth="2"
                strokeDasharray="4 6"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 2, delay: 0.7 }}
              />
              <motion.path
                d="M0,95 C200,98 400,100 600,98 C800,90 900,85 1000,92"
                fill="none"
                stroke="#06b6d4"
                strokeWidth="2"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 2, delay: 0.9 }}
              />
            </svg>

            <div className="flex items-center mt-8 space-x-6">
              {[
                { label: 'srv-us-east-01', color: 'blue' },
                { label: 'srv-us-east-02', color: 'cyan' },
                { label: 'srv-db-prod-01', color: 'cyan' }
              ].map((node) => (
                <div key={node.label} className="flex items-center space-x-2 cursor-default group/node">
                  <div className={`w-1.5 h-1.5 rounded-full bg-${node.color === 'blue' ? 'blue-500' : 'cyan-500'} group-hover/node:scale-125 transition-transform`} />
                  <span className="text-[10px] font-bold text-gray-500 group-hover/node:text-gray-300 transition-colors uppercase tracking-tighter">{node.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Tall Traffic Origins Map */}
      <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6 flex flex-col hover:border-white/10 transition-all duration-300">
        <div className="flex justify-between items-center mb-8">
          <div>
            <h3 className="text-lg font-bold tracking-tight text-white">Traffic Origins</h3>
            <p className="text-[10px] text-gray-500 mt-0.5">Live connection map</p>
          </div>
          <span className="px-2 py-0.5 rounded bg-white/5 text-[9px] text-gray-400 font-bold uppercase tracking-wider">Global</span>
        </div>
        
        <div className="flex overflow-hidden relative flex-1 min-h-[400px] justify-center items-center mb-8 rounded-2xl border bg-black/20 border-white/5">
          <div className="absolute inset-0 opacity-10 pointer-events-none" 
            style={{ 
              backgroundImage: 'radial-gradient(circle at 2px 2px, rgba(255,255,255,0.1) 1px, transparent 0)',
              backgroundSize: '24px 24px'
            }} 
          />
          <img src="https://api.dicebear.com/7.x/shapes/svg?seed=Map&backgroundColor=0d0b14" alt="World Map" className="object-cover w-full h-full opacity-20 grayscale" />
          
          {/* Pulsing Hotspots */}
          <div className="absolute top-[35%] left-[25%] group/dot">
            <div className="absolute w-3 h-3 bg-blue-500 rounded-full animate-ping" />
            <div className="w-3 h-3 bg-blue-500 rounded-full relative shadow-[0_0_15px_rgba(37,99,235,0.8)]" />
          </div>
          <div className="absolute top-[45%] left-[55%] group/dot">
            <div className="absolute w-2 h-2 bg-cyan-500 rounded-full animate-ping" />
            <div className="w-2 h-2 bg-cyan-500 rounded-full relative shadow-[0_0_15px_rgba(6,182,212,0.8)]" />
          </div>
          <div className="absolute bottom-[30%] right-[25%] group/dot">
            <div className="absolute w-2 h-2 bg-blue-500 rounded-full animate-ping" />
            <div className="w-2 h-2 bg-blue-500 rounded-full relative shadow-[0_0_15px_rgba(37,99,235,0.8)]" />
          </div>

          <div className="absolute right-6 bottom-6 left-6">
            <div className="bg-[#1a1625]/90 backdrop-blur-md border border-white/10 rounded-xl p-4 shadow-2xl">
              <div className="flex justify-between items-center mb-3">
                <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Active Sessions</span>
                <span className="text-xs font-bold text-white">42,900</span>
              </div>
              <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
                <motion.div 
                  initial={{ width: 0 }}
                  animate={{ width: '65%' }}
                  className="h-full bg-gradient-to-r from-blue-600 to-cyan-500 shadow-[0_0_10px_rgba(37,99,235,0.5)]"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-5">
          {[
            { region: 'North America', val: 65, color: 'blue' },
            { region: 'Europe', val: 25, color: 'cyan' },
            { region: 'Asia Pacific', val: 10, color: 'blue' }
          ].map(r => (
            <div key={r.region} className="flex justify-between items-center cursor-default group/item">
              <div className="flex items-center space-x-3">
                <div className={`w-1.5 h-1.5 rounded-full bg-${r.color === 'blue' ? 'blue-500' : 'cyan-500'} shadow-[0_0_8px_rgba(37,99,235,0.4)] transition-all group-hover/item:scale-125`} />
                <span className="text-[11px] text-gray-400 font-medium group-hover/item:text-gray-300 transition-colors">{r.region}</span>
              </div>
              <span className="text-[11px] font-bold text-white group-hover/item:text-blue-400 transition-colors">{r.val}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>

    {/* Bottom Table */}
    <div className="bg-[#1a1625] border border-white/5 rounded-2xl overflow-hidden">
      <div className="flex justify-between items-center p-6 border-b border-white/5">
        <h3 className="text-lg font-bold tracking-tight text-white">Infrastructure Status</h3>
        <button className="bg-white/5 hover:bg-white/10 text-white px-3 py-1.5 rounded-lg text-[10px] font-bold transition-all flex items-center space-x-2 border border-white/5">
          <Filter size={12} />
          <span>All Status</span>
        </button>
      </div>
      <table className="w-full text-xs text-left">
        <thead className="bg-white/[0.02] text-gray-500 uppercase tracking-widest text-[9px] font-bold">
          <tr>
            <th className="px-6 py-4">Node Name</th>
            <th className="px-6 py-4">IP Address</th>
            <th className="px-6 py-4">Current Load</th>
            <th className="px-6 py-4">Uptime</th>
            <th className="px-6 py-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {[
            { name: 'srv-us-east-01', ip: '192.168.1.101', load: 42, uptime: '142:28', status: 'healthy' },
            { name: 'srv-us-east-02', ip: '192.168.1.102', load: 78, uptime: '24:12', status: 'warning' }
          ].map(node => (
            <tr key={node.name} className="hover:bg-white/[0.02] transition-colors group">
              <td className="px-6 py-4">
                <span className="font-medium text-gray-400">{node.name}</span>
              </td>
              <td className="px-6 py-4 text-gray-500 font-mono text-[10px]">{node.ip}</td>
              <td className="px-6 py-4">
                <div className="flex items-center space-x-3 w-40">
                  <div className="overflow-hidden flex-1 h-1 rounded-full bg-white/5">
                    <div className="h-full bg-green-500" style={{ width: `${node.load}%` }} />
                  </div>
                  <span className="text-[10px] font-bold text-gray-500">{node.load}%</span>
                </div>
              </td>
              <td className="px-6 py-4 font-medium text-gray-500">{node.uptime}</td>
              <td className="px-6 py-4 text-right">
                <div className="flex justify-end space-x-3 text-gray-600">
                  <button className="transition-colors hover:text-white"><RotateCcw size={14} /></button>
                  <button className="transition-colors hover:text-white"><Settings size={14} /></button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </motion.div>
);


/* ------------------------------------------------------------------
   3. Database View
------------------------------------------------------------------ */

const DatabaseView = () => (
  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
    <div className="flex justify-between items-center">
      <div>
        <h1 className="mb-2 text-2xl font-bold tracking-tight text-white">Database & Permissions</h1>
        <p className="text-sm text-gray-500">Manage database health metrics and user access roles.</p>
      </div>
      <div className="flex space-x-3">
        <button className="flex items-center px-4 py-2 space-x-2 text-xs font-bold text-white rounded-xl border transition-all bg-white/5 hover:bg-white/10 border-white/5">
          <Download size={14} />
          <span>Export Report</span>
        </button>
        <button className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 shadow-[0_0_15px_rgba(37,99,235,0.3)]">
          <Settings size={14} />
          <span>Config DB</span>
        </button>
      </div>
    </div>

    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
      <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6 flex items-center space-x-6">
        <div className="flex relative justify-center items-center w-16 h-16">
          <svg className="w-full h-full -rotate-90">
            <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="4" className="text-white/5" />
            <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="4" className="text-blue-500" strokeDasharray="175.9" strokeDashoffset="44" />
          </svg>
          <span className="absolute text-xs font-bold text-white">75%</span>
        </div>
        <div>
          <p className="text-gray-500 text-[10px] uppercase font-bold tracking-wider mb-1">Storage Usage</p>
          <h3 className="text-xl font-bold text-white">230 <span className="text-sm text-gray-600">/ 500 GB</span></h3>
        </div>
      </div>
      <StatCard title="Avg Query Time" value="12ms" icon={Activity} trend="down" trendValue="15%" />
      <StatCard title="Active Connections" value="42" icon={User} subtitle="Live at 12:45 PM" />
      <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6">
        <div className="flex justify-between items-start mb-4">
          <p className="text-gray-500 text-[10px] uppercase font-bold tracking-wider">System Status</p>
          <div className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]" />
        </div>
        <h3 className="mb-1 text-xl font-bold text-white">Operational</h3>
        <p className="text-[10px] text-gray-500">Uptime: 99.99% (30 days)</p>
        <div className="flex mt-4 space-x-1">
          {[1,1,1,1,1,0.5].map((s, i) => (
            <div key={i} className={`flex-1 h-3 rounded-sm ${s === 1 ? 'bg-green-500/40' : 'bg-orange-500/40'}`} />
          ))}
        </div>
      </div>
    </div>

    <div className="bg-[#1a1625] border border-white/5 rounded-2xl overflow-hidden">
      <div className="flex flex-wrap gap-4 justify-between items-center p-6 border-b border-white/5">
        <div className="flex items-center space-x-3">
          <UserPlus size={20} className="text-blue-400" />
          <h3 className="text-lg font-bold text-white">Member Management</h3>
          <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 text-[10px] font-bold">142</span>
        </div>
        <div className="flex items-center space-x-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 text-gray-500 -translate-y-1/2" size={14} />
            <input type="text" placeholder="Search members..." className="bg-white/5 border border-white/10 rounded-lg py-1.5 pl-9 pr-3 text-[10px] focus:outline-none focus:ring-1 focus:ring-blue-500" />
          </div>
          <select className="bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-[10px] font-bold focus:outline-none">
            <option>All Roles</option>
            <option>Owner</option>
            <option>Editor</option>
            <option>Viewer</option>
          </select>
          <button className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all flex items-center space-x-2">
            <Plus size={14} />
            <span>Add Member</span>
          </button>
        </div>
      </div>
      <table className="w-full text-xs text-left">
        <thead className="bg-white/5 text-gray-500 uppercase tracking-widest text-[10px] font-bold">
          <tr>
            <th className="px-6 py-4">Member</th>
            <th className="px-6 py-4">Role</th>
            <th className="px-6 py-4">Permissions</th>
            <th className="px-6 py-4">Last Active</th>
            <th className="px-6 py-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {[
            { name: 'Alice Chen', email: 'alice.c@company.com', role: 'Owner', perms: ['R', 'W', 'D'], active: 'Active now', img: '1' },
            { name: 'Mark Doe', email: 'mark.d@company.com', role: 'Editor', perms: ['R', 'W'], active: '2 hours ago', img: '2' },
            { name: 'Sarah Smith', email: 'sarah.s@company.com', role: 'Viewer', perms: ['R'], active: '1 day ago', img: '3' },
            { name: 'David Kim', email: 'david.k@company.com', role: 'Editor', perms: ['R', 'W'], active: '3 days ago', img: '4' }
          ].map(user => (
            <tr key={user.email} className="hover:bg-white/[0.02] transition-colors group">
              <td className="px-6 py-4">
                <div className="flex items-center space-x-3">
                  <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${user.img}`} alt={user.name} className="w-8 h-8 rounded-full bg-white/5" />
                  <div>
                    <p className="font-medium text-white">{user.name}</p>
                    <p className="text-gray-500 text-[10px]">{user.email}</p>
                  </div>
                </div>
              </td>
              <td className="px-6 py-4">
                <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-medium">{user.role}</span>
              </td>
              <td className="px-6 py-4">
                <div className="flex space-x-1">
                  {user.perms.map(p => (
                    <span key={p} className="w-5 h-5 flex items-center justify-center rounded bg-white/5 text-gray-500 font-bold text-[9px] border border-white/5">{p}</span>
                  ))}
                </div>
              </td>
              <td className="px-6 py-4 text-gray-400">
                <div className="flex items-center space-x-2">
                  {user.active === 'Active now' && <div className="w-1.5 h-1.5 rounded-full bg-green-500" />}
                  <span>{user.active}</span>
                </div>
              </td>
              <td className="px-6 py-4 text-right">
                <button className="p-1.5 hover:bg-white/5 rounded text-gray-500 hover:text-white"><MoreVertical size={16} /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </motion.div>
);

/* ------------------------------------------------------------------
   4. Security View
------------------------------------------------------------------ */

const SecurityView = () => (
  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
    <div className="flex justify-between items-center">
      <div>
        <h1 className="mb-2 text-3xl font-bold text-white">Security Audit Log</h1>
        <p className="text-sm text-gray-500">Track and analyze system events, user activities, and security alerts.</p>
      </div>
      <button className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 shadow-[0_0_15px_rgba(37,99,235,0.3)]">
        <Download size={14} />
        <span>Export Logs</span>
      </button>
    </div>

    <div className="bg-[#1a1625] border border-white/5 rounded-2xl p-6">
      <div className="flex flex-wrap gap-4 items-center mb-8">
        <div className="relative flex-1 min-w-[300px]">
          <Search className="absolute left-4 top-1/2 text-gray-500 -translate-y-1/2" size={16} />
          <input type="text" placeholder="Search by Event ID, Action, IP Address, or User..." className="w-full bg-white/5 border border-white/10 rounded-xl py-2.5 pl-12 pr-4 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all" />
        </div>
        <button className="bg-white/5 hover:bg-white/10 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 border border-white/5">
          <Clock size={14} className="text-blue-400" />
          <span>Oct 20, 2023 - Oct 25, 2023</span>
        </button>
        <button className="bg-white/5 hover:bg-white/10 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 border border-white/5">
          <ShieldAlert size={14} className="text-cyan-400" />
          <span>Severity: All</span>
        </button>
        <button className="bg-white/5 hover:bg-white/10 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 border border-white/5">
          <User size={14} className="text-blue-400" />
          <span>User/Agent</span>
        </button>
        <button className="text-gray-500 transition-colors hover:text-white">
          <RotateCcw size={16} />
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[800px]">
          <thead className="text-gray-500 uppercase tracking-widest text-[10px] font-bold">
            <tr>
              <th className="px-6 py-4 border-b border-white/5">Timestamp</th>
              <th className="px-6 py-4 border-b border-white/5">Severity</th>
              <th className="px-6 py-4 border-b border-white/5">User / Agent</th>
              <th className="px-6 py-4 border-b border-white/5">Action</th>
              <th className="px-6 py-4 border-b border-white/5">IP Address</th>
              <th className="px-6 py-4 text-right border-b border-white/5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {[
              { time: '2023-10-24 14:02:11', severity: 'Critical', color: 'cyan', user: 'System Agent', role: 'Bot', action: 'Database Schema Drop Attempt', desc: 'Unauthorized table drop command detected.', ip: '192.168.1.1' },
              { time: '2023-10-24 13:55:08', severity: 'Info', color: 'blue', user: 'Sarah Jenkins', role: 'Admin', action: 'Updated User Roles', desc: 'Changed permission group for user Sarah Smith.', ip: '10.0.0.42' },
              { time: '2023-10-24 12:30:15', severity: 'Warning', color: 'blue', user: 'API Gateway', role: 'System', action: 'High Latency Detected', desc: 'Response time > 2000ms on /api/v1/auth.', ip: '127.0.0.1' },
              { time: '2023-10-24 10:15:22', severity: 'Info', color: 'blue', user: 'John Doe', role: 'User', action: 'Login Successful', desc: 'Authenticated via OAuth2 (Google).', ip: '192.168.0.55' },
              { time: '2023-10-24 09:42:10', severity: 'Success', color: 'green', user: 'Backup Service', role: 'System', action: 'Daily Snapshot Created', desc: 'Volume vol-0a3bc4cf backed up successfully.', ip: '10.0.1.200' }
            ].map((log, i) => (
              <tr key={i} className="hover:bg-white/[0.02] transition-colors group relative">
                <td className="px-6 py-6 font-medium text-gray-400">{log.time}</td>
                <td className="px-6 py-6">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-${log.color}-500/10 text-${log.color}-400 border border-${log.color}-500/20`}>
                    {log.severity}
                  </span>
                </td>
                <td className="px-6 py-6">
                  <div className="flex items-center space-x-3">
                    <div className="w-8 h-8 rounded bg-white/5 flex items-center justify-center text-[10px] font-bold text-gray-400">
                      {log.user.split(' ').map(n => n[0]).join('')}
                    </div>
                    <div>
                      <p className="font-medium text-white">{log.user}</p>
                      <p className="text-gray-600 text-[9px] uppercase font-bold tracking-tighter">{log.role}</p>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-6">
                  <div>
                    <p className="font-medium text-white">{log.action}</p>
                    <p className="text-gray-600 text-[10px] mt-1 line-clamp-1">{log.desc}</p>
                  </div>
                </td>
                <td className="px-6 py-6 font-mono text-gray-400">{log.ip}</td>
                <td className="px-6 py-6 text-right">
                  <button className="p-1.5 hover:bg-white/5 rounded text-gray-500 hover:text-white transition-colors opacity-0 group-hover:opacity-100">
                    <MoreVertical size={16} />
                  </button>
                </td>
                {log.severity === 'Critical' && <div className="absolute top-0 bottom-0 left-0 w-1 bg-cyan-500" />}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-between items-center mt-8 text-xs font-medium text-gray-500">
        <span>Showing 1 to 5 of 1,284 events</span>
        <div className="flex space-x-2">
          <button className="px-4 py-2 rounded-lg transition-all bg-white/5 hover:bg-white/10">Previous</button>
          <button className="px-4 py-2 rounded-lg transition-all bg-white/5 hover:bg-white/10">Next</button>
        </div>
      </div>
    </div>
  </motion.div>
);

/* ------------------------------------------------------------------
   Main Dashboard Component
------------------------------------------------------------------ */

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState('infra');
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  
  return (
    <div className="ui-zoom min-h-screen bg-[#0d0b14] text-gray-300 font-sans selection:bg-blue-500/30">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 h-full w-60 bg-[#0d0b14] border-r border-white/5 z-50 flex flex-col p-6">
        <div className="flex items-center px-1 mb-12 space-x-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shadow-[0_0_15px_rgba(37,99,235,0.4)]">
            <Zap size={18} className="text-white" fill="white" />
          </div>
          <h2 className="text-sm font-bold tracking-tight text-white">InfraManager</h2>
        </div>

        <div className="mb-4">
          <p className="text-[9px] font-bold text-gray-600 uppercase tracking-[0.2em] px-3 mb-4">Dashboard</p>
          <nav className="space-y-1">
            <SidebarItem icon={LayoutDashboard} label="Traffic Overview" isActive={activeTab === 'infra'} onClick={() => setActiveTab('infra')} />
            <SidebarItem icon={Server} label="Servers" isActive={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} />
            <SidebarItem icon={MapIcon} label="Map View" isActive={false} onClick={() => {}} />
            <SidebarItem icon={BarChart3} label="Analytics" isActive={false} onClick={() => {}} />
          </nav>
        </div>

        <div className="mb-4">
          <p className="text-[9px] font-bold text-gray-600 uppercase tracking-[0.2em] px-3 mb-4">System</p>
          <nav className="space-y-1">
            <SidebarItem icon={ShieldCheck} label="Security" isActive={activeTab === 'security'} onClick={() => setActiveTab('security')} />
            <SidebarItem icon={Settings} label="Settings" isActive={activeTab === 'settings'} onClick={() => setActiveTab('settings')} />
          </nav>
        </div>

        <div className="mt-auto">
          <div className="p-4 rounded-2xl border transition-all duration-300 cursor-pointer bg-blue-600/5 border-blue-500/10 group hover:bg-blue-600/10">
            <div className="flex items-center mb-3 space-x-3">
              <div className="p-2 text-blue-400 rounded-lg transition-all duration-300 bg-blue-500/20 group-hover:bg-blue-500 group-hover:text-white">
                <MessageSquare size={16} />
              </div>
              <p className="text-[11px] font-bold text-white uppercase tracking-wider">Feedback</p>
            </div>
            <p className="text-[10px] text-gray-500 leading-relaxed mb-3">Help us improve the dashboard with your suggestions.</p>
            <button 
              onClick={() => window.dispatchEvent(new CustomEvent('open-feedback'))}
              className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold rounded-lg transition-all shadow-[0_0_10px_rgba(37,99,235,0.2)]"
            >
              Send Feedback
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex flex-col ml-60 min-h-screen">
        {/* Top Nav */}
        <header className="h-16 flex items-center justify-between px-8 border-b border-white/5 sticky top-0 bg-[#0d0b14]/80 backdrop-blur-md z-40">
          <div className="flex items-center space-x-4">
             <div className="relative group">
              <Search className="absolute left-3 top-1/2 text-gray-500 transition-colors -translate-y-1/2 group-focus-within:text-blue-400" size={14} />
              <input 
                type="text" 
                placeholder="Search IP or Node..." 
                className="bg-white/5 border border-white/5 rounded-lg py-1.5 pl-9 pr-4 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500/30 w-64 transition-all"
              />
            </div>
          </div>

          <div className="flex items-center space-x-5">
            <div className="mx-2 w-px h-6 bg-white/5" />
            <div className="relative">
              <Bell size={18} className="text-gray-400 transition-colors cursor-pointer hover:text-white" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-blue-500 border-2 border-[#0d0b14] rounded-full" />
            </div>
            
            <div className="relative">
              <button 
                onClick={() => setIsProfileOpen(!isProfileOpen)}
                className={`flex items-center space-x-2 p-1 rounded-xl transition-all duration-300 ${isProfileOpen ? 'bg-white/5' : 'hover:bg-white/5'}`}
              >
                <div className="w-8 h-8 rounded-lg overflow-hidden border border-white/10 bg-white/5 p-0.5">
                  <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=Alex" alt="Admin" className="w-full h-full rounded-md" />
                </div>
                <ChevronDown size={14} className={`text-gray-500 transition-transform duration-300 ${isProfileOpen ? 'rotate-180' : ''}`} />
              </button>

              <AnimatePresence>
                {isProfileOpen && (
                  <>
                    <motion.div 
                      initial={{ opacity: 0 }} 
                      animate={{ opacity: 1 }} 
                      exit={{ opacity: 0 }}
                      onClick={() => setIsProfileOpen(false)}
                      className="fixed inset-0 z-40"
                    />
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      className="absolute right-0 mt-3 w-64 bg-[#1a1625] border border-white/10 rounded-2xl shadow-2xl z-50 overflow-hidden"
                    >
                      <div className="p-5 bg-gradient-to-br to-transparent border-b border-white/5 from-blue-600/10">
                        <div className="flex items-center mb-4 space-x-4">
                          <div className="relative">
                            <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=Alex" className="w-12 h-12 rounded-xl border bg-white/5 border-white/10" />
                            <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-green-500 border-2 border-[#1a1625] rounded-full" />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-white">Alex Morgan</p>
                            <p className="text-[10px] text-gray-500">alex@inframanager.io</p>
                          </div>
                        </div>
                        <div className="flex items-center space-x-2">
                          <span className="px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-widest bg-blue-500 text-white shadow-[0_0_10px_rgba(37,99,235,0.4)]">Admin</span>
                          <div className="flex items-center space-x-1">
                            <div className="w-1 h-1 bg-green-500 rounded-full" />
                            <span className="text-[9px] text-gray-500 font-bold uppercase tracking-tighter">Online</span>
                          </div>
                        </div>
                      </div>

                      <div className="p-2">
                        {[
                          { icon: User, label: 'Profile Details' },
                          { icon: CreditCard, label: 'Billing & Plans' },
                          { icon: Bell, label: 'Notifications', badge: true },
                          { icon: Settings, label: 'Settings' }
                        ].map((item, i) => (
                          <button key={i} className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl text-gray-400 hover:text-white hover:bg-white/5 transition-all group">
                            <item.icon size={16} className="text-gray-500 transition-colors group-hover:text-blue-400" />
                            <span className="text-[11px] font-semibold flex-1 text-left">{item.label}</span>
                            {item.badge && <div className="w-1.5 h-1.5 rounded-full bg-cyan-500" />}
                          </button>
                        ))}
                      </div>

                      <div className="p-2 border-t border-white/5 bg-white/[0.01]">
                        <button className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl text-red-400 hover:bg-red-500/10 transition-all group">
                          <LogOut size={16} />
                          <span className="text-[11px] font-bold">Sign out</span>
                        </button>
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <div className="flex-1 p-6 lg:p-10">
          <AnimatePresence mode="wait">
            {activeTab === 'dashboard' && <OverviewView key="overview" />}
            {activeTab === 'anomalies' && <AnomaliesView key="anomalies" />}
            {activeTab === 'infra' && <InfrastructureView key="infra" />}
            {activeTab === 'db' && <DatabaseView key="db" />}
            {activeTab === 'security' && <SecurityView key="security" />}
            {activeTab === 'settings' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center justify-center h-[60vh] text-center">
                <div className="flex justify-center items-center mb-6 w-20 h-20 rounded-full bg-blue-500/10">
                  <Settings className="text-blue-500" size={40} />
                </div>
                <h2 className="mb-2 text-2xl font-bold text-white">Settings</h2>
                <p className="text-gray-500">Configure your admin profile and system preferences here.</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>


      {/* Floating Bottom Nav for Mobile/Tablet Feel (From Security Image) */}
      <div className="fixed bottom-8 left-1/2 -translate-x-1/2 bg-[#1a1625]/80 backdrop-blur-xl border border-white/10 rounded-full px-6 py-3 flex items-center space-x-8 shadow-2xl z-[60]">
        <button onClick={() => setActiveTab('dashboard')} className={`p-2 rounded-full transition-all ${activeTab === 'dashboard' ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/40 scale-110' : 'text-gray-500 hover:text-white'}`}>
          <LayoutDashboard size={18} />
        </button>
        <button onClick={() => setActiveTab('infra')} className={`p-2 rounded-full transition-all ${activeTab === 'infra' ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/40 scale-110' : 'text-gray-500 hover:text-white'}`}>
          <Globe size={18} />
        </button>
        <button onClick={() => setActiveTab('security')} className={`p-2 rounded-full transition-all ${activeTab === 'security' ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/40 scale-110' : 'text-gray-500 hover:text-white'}`}>
          <ShieldCheck size={18} />
        </button>
        <button onClick={() => setActiveTab('db')} className={`p-2 rounded-full transition-all ${activeTab === 'db' ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/40 scale-110' : 'text-gray-500 hover:text-white'}`}>
          <Database size={18} />
        </button>
        <div className="w-px h-4 bg-white/10" />
        <button className="relative p-2 text-gray-500 hover:text-white">
          <Bell size={18} />
          <span className="absolute top-1 right-1 w-2 h-2 bg-blue-500 rounded-full" />
        </button>
        <button onClick={() => setActiveTab('settings')} className={`p-2 rounded-full transition-all ${activeTab === 'settings' ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/40 scale-110' : 'text-gray-500 hover:text-white'}`}>
          <Settings size={18} />
        </button>
      </div>
    </div>
  );
}