reset
set title 'R3 Deviation vs. Load Current i2 (All +/-5%, sample 3000 of 200000)'
set xlabel 'R3 Deviation (%)'
set ylabel 'Load Current i2 (mA)'
set xrange [-5.4:5.4]
set yrange [10.19:12.70]
set grid back
set key top right opaque box
plot 'scatter_pass.dat' using 1:2 title 'Pass' with points pt 7 ps 0.65 lc rgb '#059669', \
     'scatter_fail.dat' using 1:2 title 'Fail' with points pt 7 ps 0.65 lc rgb '#DC2626', \
     'scatter_spec.dat' using 1:2 title 'Spec Limits' with lines lw 2.2 dt 2 lc rgb '#0F172A'
