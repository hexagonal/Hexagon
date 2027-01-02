import Effects.Basis
/- Recursion whose calls hand on DIFFERENT callbacks from the ones received.
   The summaries of one axis still have a least solution, and it is additive. -/
namespace Dep.Recur

-- An invocation body. `call j args` calls group member j, and each argument is a
-- fresh function that may use the callbacks in scope and call the group again.
inductive Term (n k m : Nat)
  | prim (b : Bool) : Term n k m
  | invoke (i : Fin m) : Term n k m
  | seq (p q : Term n k m) : Term n k m
  | call (j : Fin k) (args : Fin n → Term n k m) : Term n k m

variable {n k m : Nat}
abbrev Sol (n k : Nat) := Fin k → Rule n
def eval (s : Sol n k) : Term n k m → Rule m
  | .prim b => fun _ => b
  | .invoke i => fun x => x i
  | .seq p q => fun x => eval s p x || eval s q x
  | .call j args => fun x => s j (fun i => eval s (args i) x)

def AllAdd (s : Sol n k) := ∀ j, Additive (s j)
def Le (s t : Sol n k) := ∀ j, Below (s j) (t j)

theorem additive (s : Sol n k) (hs : AllAdd s) (t : Term n k m) : Additive (eval s t) := by
  induction t with
  | prim b => intro x y; cases b <;> rfl
  | invoke i => intro x y; rfl
  | seq p q hp hq =>
    intro x y; simp only [eval,hp x y,hq x y]
    cases eval s p x <;> cases eval s p y <;> cases eval s q x <;> rfl
  | call j args ih => exact subst (s j) (hs j) (fun i => eval s (args i)) ih

theorem mono (s t : Sol n k) (ht : AllAdd t) (h : Le s t) (b : Term n k m) :
    Below (eval s b) (eval t b) := by
  induction b with
  | prim b => exact fun _ h => h
  | invoke i => exact fun _ h => h
  | seq p q hp hq =>
    intro x; simp only [eval,Bool.or_eq_true]
    exact fun a => a.elim (fun u => .inl (hp x u)) (fun u => .inr (hq x u))
  | call j args ih =>
    intro x a
    exact monotone _ (ht j) _ _ (fun i => ih i x) (h j _ a)

abbrev Group (n k : Nat) := Fin k → Term n k n
def step (g : Group n k) (s : Sol n k) : Sol n k := fun j => eval s (g j)
def iter (g : Group n k) : Nat → Sol n k
  | 0 => fun _ _ => false
  | a+1 => step g (iter g a)

theorem iterAdd (g : Group n k) (a : Nat) : AllAdd (iter g a) := by
  induction a with
  | zero => intro _ _ _; rfl
  | succ a ih => exact fun j => additive _ ih (g j)

theorem grows (g : Group n k) (a : Nat) : Le (iter g a) (iter g (a+1)) := by
  induction a with
  | zero => intro _ _ h; contradiction
  | succ a ih => exact fun j => mono _ _ (iterAdd g (a+1)) ih (g j)

-- Least among ALL additive solutions, at every stage.
theorem least (g : Group n k) (t : Sol n k) (ht : AllAdd t) (closed : Le (step g t) t) (a : Nat) :
    Le (iter g a) t := by
  induction a with
  | zero => intro _ _ h; contradiction
  | succ a ih => exact fun j x h => closed j x (mono _ _ ht ih (g j) x h)

-- Termination. A summary is fixed by silence and the singletons, so the group has
-- k * (n + 1) probes, and every round that changes anything turns one on.
def probes (n k : Nat) : List (Fin k × Option (Fin n)) :=
  (List.finRange k).flatMap fun j => (none :: (List.finRange n).map some).map fun o => (j,o)
def at' (s : Sol n k) (p : Fin k × Option (Fin n)) : Bool :=
  match p.2 with | none => s p.1 zero | some i => s p.1 (single i)
def score (s : Sol n k) := ((probes n k).filter (at' s)).length

theorem mem (p : Fin k × Option (Fin n)) : p ∈ probes n k := by
  obtain ⟨j,o⟩ := p
  cases o <;> simp [probes]
theorem size : (probes n k).length = k * (n+1) := by
  simp [probes,List.length_flatMap,List.map_const']

theorem scoreAux {A : Type} (f g : A → Bool) (h : ∀ a, f a → g a) (l : List A) :
    (l.filter f).length ≤ (l.filter g).length ∧
    ((∃ a ∈ l, f a ≠ g a) → (l.filter f).length < (l.filter g).length) := by
  induction l with
  | nil => simp
  | cons a l ih =>
    have ha := h a
    obtain ⟨i,j⟩ := ih
    constructor
    · cases e : f a <;> cases e' : g a <;> simp_all <;> omega
    · rintro ⟨b,hb,d⟩
      rcases List.mem_cons.mp hb with r|r
      · subst r; cases e : f b <;> cases e' : g b <;> simp_all <;> omega
      · have := j ⟨b,r,d⟩
        cases e : f a <;> cases e' : g a <;> simp_all <;> omega

theorem sameProbes (s t : Sol n k) (hs : AllAdd s) (ht : AllAdd t)
    (h : ∀ p, at' s p = at' t p) : s = t := by
  funext j
  rw [← reconstruct _ (hs j),← reconstruct _ (ht j)]
  have z : s j zero = t j zero := h (j,none)
  have o : ∀ i, s j (single i) = t j (single i) := fun i => h (j,some i)
  simp [encode,z,o]

theorem progress (g : Group n k) (a : Nat) (d : iter g a ≠ iter g (a+1)) :
    score (iter g a) < score (iter g (a+1)) := by
  have up : ∀ p, at' (iter g a) p → at' (iter g (a+1)) p := by
    rintro ⟨j,o⟩; cases o <;> exact grows g a j _
  apply (scoreAux _ _ up _).2
  apply Classical.byContradiction
  intro no
  exact d (sameProbes _ _ (iterAdd g a) (iterAdd g (a+1)) fun p =>
    Classical.byContradiction fun q => no ⟨p,mem p,q⟩)

theorem bound (g : Group n k) (a : Nat) (d : iter g a ≠ iter g (a+1)) :
    a+1 ≤ score (iter g (a+1)) := by
  induction a with
  | zero => have := progress g 0 d; omega
  | succ a ih =>
    have p : iter g a ≠ iter g (a+1) := fun e => d (congrArg (step g) e)
    have := ih p; have := progress g (a+1) d; omega

def solve (g : Group n k) := iter g (k*(n+1))
theorem fixed (g : Group n k) : step g (solve g) = solve g := by
  symm
  apply Classical.byContradiction
  intro d
  have h := bound g _ d
  have : score (iter g (k*(n+1)+1)) ≤ k*(n+1) := by
    unfold score; rw [← size (n := n) (k := k)]; exact List.length_filter_le _ _
  omega

-- Execution. `fuel` bounds unfoldings, so every finite run has one. A callback's
-- behaviours are the observations (did it do the effect?) it may make.
abbrev May (m : Nat) := Fin m → Bool → Prop
-- One unfolding, given what each member may do when handed its callbacks.
def act (r : Fin k → May n → Bool → Prop) (cb : May m) : Term n k m → Bool → Prop
  | .prim b => fun o => o = b
  | .invoke i => cb i
  | .seq p q => fun o => ∃ u v, act r cb p u ∧ act r cb q v ∧ o = (u || v)
  | .call j args => r j (fun i => act r cb (args i))
def member (g : Group n k) : Nat → Fin k → May n → Bool → Prop
  | 0, _, _ => fun o => o = false          -- cut off: a finite prefix
  | f+1, j, cb => act (member g f) cb (g j)

theorem actSound (g : Group n k) (r : Fin k → May n → Bool → Prop)
    (hr : ∀ j cb (x : Env n), (∀ i (o : Bool), cb i o → o → x i) → ∀ o : Bool, r j cb o → o → solve g j x)
    (cb : May m) (x : Env m) (ok : ∀ i (o : Bool), cb i o → o → x i) (t : Term n k m) :
    ∀ o : Bool, act r cb t o → o → eval (solve g) t x := by
  induction t with
  | prim b => intro o h w; simp only [act] at h; rw [h] at w; exact w
  | invoke i => exact fun o h w => ok i o h w
  | seq p q hp hq =>
    rintro o ⟨u,v,a,b,rfl⟩ w
    simp only [eval,Bool.or_eq_true] at *
    exact w.elim (fun c => .inl (hp u a c)) (fun c => .inr (hq v b c))
  | call j args h => exact fun o a w => hr j _ _ (fun i o' b c => h i o' b c) o a w

theorem sound (g : Group n k) (f : Nat) (j : Fin k) (cb : May n) (x : Env n)
    (ok : ∀ i (o : Bool), cb i o → o → x i) : ∀ o : Bool, member g f j cb o → o → solve g j x := by
  induction f generalizing j cb x with
  | zero => intro o h w; simp only [member] at h; rw [h] at w; contradiction
  | succ f ih =>
    intro o h w
    have := actSound g (member g f) (fun j cb x ok => ih j cb x ok) cb x ok (g j) o h w
    rw [← fixed g]; exact this

-- Row 89's shape. `go(f) = if done then f!() else go!(() => { log~(); f!() })`
def wraps : Group 1 1 := fun _ => .seq (.invoke 0) (.call 0 fun _ => .seq (.prim true) (.invoke 0))
-- A swap, `go(a, b) = { a!(); go!(b, a) }`, and a call nested in the argument.
def swaps : Group 2 1 := fun _ => .seq (.invoke 0) (.call 0 fun i => .invoke (if i = 0 then 1 else 0))
def nests : Group 2 1 := fun _ => .seq (.invoke 0)
  (.call 0 fun i => if i = 0 then .call 0 (fun _ => .invoke 1) else .prim false)
def readOff {n k : Nat} (g : Group n k) (j : Fin k) : Bool × List Bool :=
  (solve g j zero, (List.finRange n).map fun i => solve g j (single i))
-- `wraps` acts even on a silent callback. Keeping the received callbacks says it does not.
def keeps : Group 1 1 := fun _ => .seq (.invoke 0) (.call 0 fun _ => .invoke 0)
theorem examples : readOff wraps 0 = (true,[true]) ∧ readOff keeps 0 = (false,[true]) ∧
    readOff swaps 0 = (false,[true,true]) ∧ readOff nests 0 = (false,[true,true]) := by decide
end Dep.Recur
