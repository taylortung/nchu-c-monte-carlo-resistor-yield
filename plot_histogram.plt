reset
set title 'Load Current i2 Distribution (N = 200000 per configuration)'
set xlabel 'Load Current i2 (mA)'
set ylabel 'Relative Frequency (%)'
set xrange [8.81:14.08]
set yrange [0:26.0]
set grid back
set key top right opaque box
plot 'hist_tol1.dat' using 1:2 title 'All +/-1%' with lines lw 2.5 lc rgb '#1E3A8A', \
     'hist_hybrid.dat' using 1:2 title 'Optimal Mix (1/1/1/5/5)' with lines lw 2.5 lc rgb '#059669', \
     'hist_tol5.dat' using 1:2 title 'All +/-5%' with lines lw 2.5 lc rgb '#0284C7', \
     'hist_tol10.dat' using 1:2 title 'All +/-10%' with lines lw 2.5 lc rgb '#EA580C', \
     'spec_bounds.dat' using 1:2 title 'Spec Bounds (+/-3.0%)' with lines lw 2.2 dt 2 lc rgb '#DC2626'
