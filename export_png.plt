# ============================================================================
# export_png.plt - 將 4 張分析圖輸出為高解析 PNG（大字體投影最佳化版，需 Gnuplot 5.0+）
# 註：本腳本之圖例良率、點數與 callout 數值對應 Windows MinGW 固定種子 202612 基準數據
#     （Fig. 1/2/3 為 Stage 2 N=200k；Fig. 4 為 Stage 1 N=50k）；
#     若以 Mode 2 或其他平台重跑數據，請同步更新標籤或改用自動產生之 plot_*.plt。
# 互動檢視請改用：load 'plot_histogram.plt' / 'plot_convergence.plt' /
#                 'plot_scatter.plt' / 'plot_pareto.plt'
# ============================================================================

# --- Figure 1: Load current distribution ---
reset
set terminal pngcairo size 1200,720 enhanced font 'Segoe UI,16' background rgb '#FFFFFF'
set output 'fig1_histogram.png'
set title 'Load Current i2 Distribution (N = 200,000 / config)' font 'Segoe UI Bold,20' tc rgb '#0F172A'
set xlabel 'Load Current i2 (mA)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set ylabel 'Relative Frequency (%)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set xrange [9.00:14.05]
set yrange [0:26.5]
set border lc rgb '#475569' lw 1.4
set tics tc rgb '#1E293B' font 'Segoe UI,15.5'
set grid back lc rgb '#94A3B8' lw 0.9 dt 3
set key top right opaque box lc rgb '#CBD5E1' spacing 1.35 font 'Segoe UI Semibold,14.5'
plot 'hist_tol1.dat' using 1:2 title 'All +/-1%  (100.00%)' with lines lw 3.4 lc rgb '#1E3A8A', \
     'hist_hybrid.dat' using 1:2 title 'Mix 1/1/1/5/5  (99.83%)' with lines lw 3.4 lc rgb '#059669', \
     'hist_tol5.dat' using 1:2 title 'All +/-5%  (64.35%)' with lines lw 3.4 lc rgb '#0284C7', \
     'hist_tol10.dat' using 1:2 title 'All +/-10%  (35.29%)' with lines lw 3.4 lc rgb '#EA580C', \
     'spec_bounds.dat' using 1:2 title 'Spec Bounds (+/-3%)' with lines lw 2.8 dt 2 lc rgb '#DC2626'
unset output

# --- Figure 2: Yield convergence (Log-Scale X: N = 10 .. 200,000) ---
reset
set terminal pngcairo size 1200,720 enhanced font 'Segoe UI,16' background rgb '#FFFFFF'
set output 'fig2_convergence.png'
set title 'Monte Carlo Yield Convergence (Log-Scale N = 10 to 200k)' font 'Segoe UI Bold,20' tc rgb '#0F172A'
set xlabel 'Number of Trials N (Log Scale)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set ylabel 'Estimated Yield (%)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set logscale x
set xrange [9.9:205000]
set yrange [20:108]
set xtics ('10' 10, '100' 100, '1k' 1000, '10k' 10000, '50k' 50000, '200k' 200000)
set border lc rgb '#475569' lw 1.4
set tics tc rgb '#1E293B' font 'Segoe UI,15.5'
set grid back lc rgb '#94A3B8' lw 0.9 dt 3
set arrow 1 from 50000,20 to 50000,108 nohead lc rgb '#64748B' lw 1.8 dt 2 back
set label 1 'Stage 1 (N = 50k)' at 44000,24.5 right font 'Segoe UI Bold,14' tc rgb '#334155'
set key at 175000,91 opaque box lc rgb '#CBD5E1' spacing 1.35 font 'Segoe UI Semibold,14.5'
plot 'yield_conv.dat' using 1:2 title 'All +/-1%  (100.00%)' with lines lw 3.4 lc rgb '#1E3A8A', \
     'yield_conv.dat' using 1:3 title 'Mix 1/1/1/5/5  (99.83%)' with lines lw 3.4 dt 2 lc rgb '#059669', \
     'yield_conv.dat' using 1:4 title 'All +/-5%  (64.35%)' with lines lw 3.4 lc rgb '#0284C7', \
     'yield_conv.dat' using 1:5 title 'All +/-10%  (35.29%)' with lines lw 3.4 lc rgb '#EA580C'
unset output

# --- Figure 3: R3 sensitivity scatter ---
reset
set terminal pngcairo size 1200,720 enhanced font 'Segoe UI,16' background rgb '#FFFFFF'
set output 'fig3_scatter.png'
set title 'R3 Deviation vs. Load Current i2 (All +/-5%, 3,000 pts)' font 'Segoe UI Bold,20' tc rgb '#0F172A'
set xlabel 'R3 Deviation (%)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set ylabel 'Load Current i2 (mA)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set xrange [-5.4:5.4]
set yrange [10.25:12.70]
set border lc rgb '#475569' lw 1.4
set tics tc rgb '#1E293B' font 'Segoe UI,15.5'
set grid back lc rgb '#94A3B8' lw 0.9 dt 3
set key top right opaque box lc rgb '#CBD5E1' spacing 1.35 font 'Segoe UI Semibold,14.5'
plot 'scatter_pass.dat' using 1:2 title 'Pass (1,957 pts)' with points pt 7 ps 0.72 lc rgb '#059669', \
     'scatter_fail.dat' using 1:2 title 'Fail (1,043 pts)' with points pt 7 ps 0.78 lc rgb '#DC2626', \
     'scatter_spec.dat' using 1:2 title 'Spec [11.10, 11.79] mA' with lines lw 3.0 dt 2 lc rgb '#0F172A'
unset output

# --- Figure 4: Cost-yield Pareto chart (Bold Callouts for Projector Readability) ---
reset
set terminal pngcairo size 1200,720 enhanced font 'Segoe UI,16' background rgb '#FFFFFF'
set output 'fig4_pareto.png'
set title 'BOM Cost vs. Yield of All 243 Combinations (N = 50k each)' font 'Segoe UI Bold,20' tc rgb '#0F172A'
set xlabel '5-Resistor BOM Cost (NT$)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set ylabel 'Circuit Yield (%)' font 'Segoe UI Bold,17' tc rgb '#1E293B'
set xrange [1.2:7.9]
set yrange [18:118]
set xtics 0.5
set ytics 20,10,100
set format x '%.1f'
set border lc rgb '#475569' lw 1.4
set tics tc rgb '#1E293B' font 'Segoe UI,15'
set grid back lc rgb '#94A3B8' lw 0.9 dt 3
set key bottom right opaque box lc rgb '#CBD5E1' spacing 1.3 font 'Segoe UI Semibold,13.5'

# Large, crisp on-chart callout labels & arrows
set label 1 ">=95% Cheapest: 1/1/1/5/10\n(NT$5.30, 98.43%)" at 2.85,106.5 center font 'Segoe UI Bold,13.5' tc rgb '#DC2626'
set arrow 1 from 4.08,104.2 to 5.20,98.7 head filled size screen 0.017,20 lc rgb '#DC2626' lw 2.2

set label 2 "Best Overall: 1/1/1/5/5\n(NT$5.50, 99.85%)" at 5.20,113.0 center font 'Segoe UI Bold,14' tc rgb '#059669'
set arrow 2 from 5.38,106.2 to 5.49,101.3 head filled size screen 0.017,20 lc rgb '#059669' lw 2.2

set label 3 "100%: 1/1/1/1/5\n(NT$6.50)" at 7.05,113.0 center font 'Segoe UI Bold,13.5' tc rgb '#1E3A8A'
set arrow 3 from 6.82,106.5 to 6.53,101.2 head filled size screen 0.017,20 lc rgb '#1E3A8A' lw 2.2

set label 4 "All +/-1% (NT$7.50)\nDominated!" at 7.12,81.5 center font 'Segoe UI Bold,13.5' tc rgb '#475569'
set arrow 4 from 7.24,87.2 to 7.48,98.6 head filled size screen 0.017,20 lc rgb '#64748B' lw 2.0 dt 2

plot 'pareto_all.dat' using 1:2 title 'All 243 combinations' with points pt 7 ps 0.95 lc rgb '#94A3B8', \
     'pareto_front.dat' using 1:2 title 'Pareto frontier (16 pts)' with linespoints lw 3.2 pt 7 ps 1.05 lc rgb '#1E3A8A', \
     'pareto_thresholds.dat' using 1:2 title '90% / 95% yield thresholds' with lines lw 2.0 dt 2 lc rgb '#EA580C', \
     'pareto_best_total.dat' using 1:2 title 'Lowest board cost: 1/1/1/5/5' with points pt 5 ps 2.5 lc rgb '#059669', \
     'pareto_best95.dat' using 1:2 title 'Cheapest >=95%: 1/1/1/5/10' with points pt 9 ps 2.8 lc rgb '#DC2626'
unset output
