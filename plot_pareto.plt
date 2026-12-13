reset
set title 'Cost vs. Yield of All 243 Resistor Combinations'
set xlabel '5-Resistor BOM Cost (NT$)'
set ylabel 'Circuit Yield (%)'
set xrange [1.2:7.8]
set yrange [18:106]
set grid back
set key bottom right opaque box
plot 'pareto_all.dat' using 1:2 title 'All 243 Combinations' with points pt 7 ps 0.8 lc rgb '#94A3B8', \
     'pareto_front.dat' using 1:2 title 'Pareto Frontier' with linespoints lw 2.5 pt 7 ps 1.0 lc rgb '#1E3A8A', \
     'pareto_thresholds.dat' using 1:2 title '90% / 95% Yield' with lines lw 1.6 dt 2 lc rgb '#EA580C', \
     'pareto_best_total.dat' using 1:2 title 'Lowest Board Cost' with points pt 5 ps 2.2 lc rgb '#059669', \
     'pareto_best95.dat' using 1:2 title 'Cheapest >= 95%' with points pt 9 ps 2.4 lc rgb '#DC2626'
