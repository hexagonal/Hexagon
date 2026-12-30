import Calls.Friendly
namespace CallStudy
namespace Paths
open Closure
variable {n : Nat}
abbrev E (n : Nat) := List (Fin n × Fin n)
def propagation (es : E n) : List (Rule (Fin n)) :=
  es.map fun e => ([(e.1,1)],(e.2,1))
def mark (i : Fin n) := fun j => if j = i then 1 else 0
def path (es : E n) (i j : Fin n) : Bool :=
  decide (1 ≤ close (propagation es) (mark i) j)
theorem start (es : E n) (i : Fin n) : path es i i := by
  simpa [path,mark] using (minimum (propagation es) (mark i)).1.1 i
theorem step {es : E n} {i j k : Fin n} (a : path es i j) (b : (j,k) ∈ es) : path es i k := by
  have r : ([(j,1)],(k,1)) ∈ propagation es := List.mem_map.mpr ⟨(j,k),b,rfl⟩
  exact (minimum (propagation es) (mark i)).1.2 _ r (by simpa [ready,holds,path] using a)
theorem induct {es : E n} {i j : Fin n} (a : path es i j) (P : Fin n → Prop)
    (base : P i) (next : ∀ u v, (u,v) ∈ es → P u → P v) : P j := by
  classical
  let x : Env (Fin n) := fun v => if P v then 1 else 0
  have m : models (propagation es) (mark i) x := by
    constructor
    · intro v; by_cases h : v = i <;> simp [mark,x,h,base]
    · intro r e
      obtain ⟨⟨u,v⟩,f,rfl⟩ := List.mem_map.mp e
      simp [ready,holds,x]
      grind
  have b := Nat.le_trans (of_decide_eq_true a) ((minimum _ _).2 x m j)
  by_cases h : P j
  · exact h
  · simp [x,h] at b
theorem trans {es : E n} {i j k : Fin n} (a : path es i j) (b : path es j k) :
    path es i k :=
  induct b (fun v => path es i v) a (fun _ _ e p => step p e)
theorem equivalent {es ds : E n} (h : ∀ e, e ∈ es ↔ e ∈ ds) (i j : Fin n) :
    path es i j = path ds i j := by
  unfold path
  rw [invariant (rs := propagation es) (ss := propagation ds)
    (by intro r; simp only [propagation,List.mem_map,h])]
end Paths
end CallStudy
