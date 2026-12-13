reset
set title 'Monte Carlo Yield Convergence (Log Scale, N = 10 .. 200000)'
set xlabel 'Number of Trials (N, Log Scale)'
set ylabel 'Estimated Yield (%)'
set logscale x
set xrange [9.9:205000]
set yrange [20:108]
set grid back
set key bottom right opaque box
plot 'yield_conv.dat' using 1:2 title 'All +/-1%' with lines lw 2.5 lc rgb '#1E3A8A', \
     'yield_conv.dat' using 1:3 title 'Optimal Mix (1/1/1/5/5)' with lines lw 2.5 dt 2 lc rgb '#059669', \
     'yield_conv.dat' using 1:4 title 'All +/-5%' with lines lw 2.5 lc rgb '#0284C7', \
     'yield_conv.dat' using 1:5 title 'All +/-10%' with lines lw 2.5 lc rgb '#EA580C'
