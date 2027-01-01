cmake_minimum_required(VERSION 3.22.1)
project("axygin_cpp")
add_library(axygin_cpp SHARED native_bridge.cpp)
target_link_libraries(axygin_cpp log android)
